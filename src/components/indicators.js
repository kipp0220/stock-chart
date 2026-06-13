// 技术指标计算工具函数

/**
 * 计算移动平均线 MA
 * @param {number[]} closePrices - 收盘价数组
 * @param {number[]} periods - 周期数组，如 [5, 10, 20, 60]
 * @returns {Object} 如 { ma5: [], ma10: [], ma20: [], ma60: [] }
 */
export const calcMA = (closePrices, periods = [5, 10, 20, 60]) => {
  const result = {};
  for (const period of periods) {
    const ma = [];
    for (let i = 0; i < closePrices.length; i++) {
      if (i < period - 1) {
        ma.push(null);
      } else {
        let sum = 0;
        for (let j = 0; j < period; j++) {
          sum += closePrices[i - j];
        }
        ma.push(parseFloat((sum / period).toFixed(2)));
      }
    }
    result[`ma${period}`] = ma;
  }
  return result;
};

/**
 * 计算 MACD
 * @param {number[]} closePrices - 收盘价数组
 * @param {number} shortPeriod - 短期 EMA 周期，默认 12
 * @param {number} longPeriod - 长期 EMA 周期，默认 26
 * @param {number} signalPeriod - 信号线 EMA 周期，默认 9
 * @returns {Object} { dif: [], dea: [], macd: [] }
 */
export const calcMACD = (closePrices, shortPeriod = 12, longPeriod = 26, signalPeriod = 9) => {
  if (closePrices.length < longPeriod) {
    return { dif: [], dea: [], macd: [] };
  }

  // 计算 EMA
  const calcEMA = (data, period) => {
    const ema = [];
    const multiplier = 2 / (period + 1);
    // 第一个值用 SMA
    let sum = 0;
    for (let i = 0; i < period; i++) {
      sum += data[i];
      ema.push(null);
    }
    ema[period - 1] = sum / period;
    for (let i = period; i < data.length; i++) {
      ema.push((data[i] - ema[i - 1]) * multiplier + ema[i - 1]);
    }
    return ema;
  };

  const emaShort = calcEMA(closePrices, shortPeriod);
  const emaLong = calcEMA(closePrices, longPeriod);

  // DIF = EMA(short) - EMA(long)
  const dif = [];
  for (let i = 0; i < closePrices.length; i++) {
    if (emaShort[i] === null || emaLong[i] === null) {
      dif.push(null);
    } else {
      dif.push(parseFloat((emaShort[i] - emaLong[i]).toFixed(2)));
    }
  }

  // DEA = EMA(DIF, signalPeriod)
  // 只对非 null 的 DIF 值计算 EMA
  const validDif = dif.filter(v => v !== null);
  const deaRaw = calcEMA(validDif, signalPeriod);

  // 将 DEA 映射回原数组长度
  const dea = [];
  let validIdx = 0;
  for (let i = 0; i < dif.length; i++) {
    if (dif[i] === null) {
      dea.push(null);
    } else {
      dea.push(deaRaw[validIdx] !== null ? parseFloat(deaRaw[validIdx].toFixed(2)) : null);
      validIdx++;
    }
  }

  // MACD 柱 = (DIF - DEA) * 2
  const macd = [];
  for (let i = 0; i < dif.length; i++) {
    if (dif[i] === null || dea[i] === null) {
      macd.push(null);
    } else {
      macd.push(parseFloat(((dif[i] - dea[i]) * 2).toFixed(2)));
    }
  }

  return { dif, dea, macd };
};

/**
 * 计算 KDJ
 * @param {number[]} highPrices - 最高价数组
 * @param {number[]} lowPrices - 最低价数组
 * @param {number[]} closePrices - 收盘价数组
 * @param {number} period - RSV 周期，默认 9
 * @returns {Object} { k: [], d: [], j: [] }
 */
export const calcKDJ = (highPrices, lowPrices, closePrices, period = 9) => {
  const k = [];
  const d = [];
  const j = [];

  for (let i = 0; i < closePrices.length; i++) {
    if (i < period - 1) {
      k.push(null);
      d.push(null);
      j.push(null);
      continue;
    }

    // 计算 RSV
    let highMax = -Infinity;
    let lowMin = Infinity;
    for (let p = 0; p < period; p++) {
      highMax = Math.max(highMax, highPrices[i - p]);
      lowMin = Math.min(lowMin, lowPrices[i - p]);
    }

    const rsv = highMax === lowMin ? 50 : ((closePrices[i] - lowMin) / (highMax - lowMin)) * 100;

    // K = 2/3 * 前K + 1/3 * RSV
    const prevK = k.length > 0 && k[k.length - 1] !== null ? k[k.length - 1] : 50;
    const prevD = d.length > 0 && d[d.length - 1] !== null ? d[d.length - 1] : 50;

    const curK = (2 / 3) * prevK + (1 / 3) * rsv;
    const curD = (2 / 3) * prevD + (1 / 3) * curK;
    const curJ = 3 * curK - 2 * curD;

    k.push(parseFloat(curK.toFixed(2)));
    d.push(parseFloat(curD.toFixed(2)));
    j.push(parseFloat(curJ.toFixed(2)));
  }

  return { k, d, j };
};

/**
 * 计算 EXPMA（指数移动平均线）
 * @param {number[]} closePrices - 收盘价数组
 * @param {number[]} periods - 周期数组，默认 [7, 14]
 * @returns {Object} { expma7: [], expma14: [] }
 */
export const calcEXPMA = (closePrices, periods = [7, 14]) => {
  const result = {};

  for (const period of periods) {
    const expma = [];
    const multiplier = 2 / (period + 1);

    for (let i = 0; i < closePrices.length; i++) {
      if (i === 0) {
        expma.push(closePrices[0]);
      } else {
        const prev = expma[i - 1];
        expma.push(parseFloat(((closePrices[i] - prev) * multiplier + prev).toFixed(2)));
      }
    }

    result[`expma${period}`] = expma;
  }

  return result;
};

/**
 * 计算 RSI
 * @param {number[]} closePrices - 收盘价数组
 * @param {number[]} periods - 周期数组，默认 [6, 12, 24]
 * @returns {Object} { rsi6: [], rsi12: [], rsi24: [] }
 */
export const calcRSI = (closePrices, periods = [6, 12, 24]) => {
  const result = {};

  for (const period of periods) {
    const rsi = [];

    for (let i = 0; i < closePrices.length; i++) {
      if (i < period) {
        rsi.push(null);
        continue;
      }

      let gainSum = 0;
      let lossSum = 0;

      for (let p = 0; p < period; p++) {
        const change = closePrices[i - p] - closePrices[i - p - 1];
        if (change > 0) {
          gainSum += change;
        } else {
          lossSum += Math.abs(change);
        }
      }

      const avgGain = gainSum / period;
      const avgLoss = lossSum / period;

      if (avgLoss === 0) {
        rsi.push(100);
      } else {
        const rs = avgGain / avgLoss;
        rsi.push(parseFloat((100 - 100 / (1 + rs)).toFixed(2)));
      }
    }

    result[`rsi${period}`] = rsi;
  }

  return result;
};
