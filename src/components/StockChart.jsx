import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import * as echarts from 'echarts';
import { calcMA, calcMACD, calcKDJ, calcRSI, calcEXPMA } from './indicators';
import { getPinyinInitials } from './pinyin';
import './StockChart.css';

// 后端API地址
const API_BASE = 'http://localhost:5001/api';

// 预加载的总天数（聚宽试用版支持前15个月~前3个月，约365个交易日）
const TOTAL_DAYS = 365;

// 常用股票列表（腾讯源不支持获取全部列表时使用）
const COMMON_STOCKS = [
  { code: '600519', name: '贵州茅台' }, { code: '000001', name: '平安银行' },
  { code: '000002', name: '万科A' }, { code: '600036', name: '招商银行' },
  { code: '601318', name: '中国平安' }, { code: '000858', name: '五粮液' },
  { code: '600030', name: '中信证券' }, { code: '601398', name: '工商银行' },
  { code: '600276', name: '恒瑞医药' }, { code: '000333', name: '美的集团' },
  { code: '600887', name: '伊利股份' }, { code: '002415', name: '海康威视' },
  { code: '601888', name: '中国中免' }, { code: '300750', name: '宁德时代' },
  { code: '002594', name: '比亚迪' }, { code: '600900', name: '长江电力' },
  { code: '601012', name: '隆基绿能' }, { code: '000568', name: '泸州老窖' },
  { code: '002714', name: '牧原股份' }, { code: '600809', name: '山西汾酒' },
  { code: '300059', name: '东方财富' }, { code: '601166', name: '兴业银行' },
  { code: '000725', name: '京东方A' }, { code: '600050', name: '中国联通' },
  { code: '601857', name: '中国石油' }, { code: '600028', name: '中国石化' },
  { code: '601628', name: '中国人寿' }, { code: '600000', name: '浦发银行' },
  { code: '000651', name: '格力电器' }, { code: '002304', name: '洋河股份' },
];

const getRandomCommonStock = () => {
  const idx = Math.floor(Math.random() * COMMON_STOCKS.length);
  return COMMON_STOCKS[idx];
};

// 获取K线数据
const fetchAllStockData = async (code, offset = 0, assetType = 'stock', source = 'tencent') => {
  try {
    let url;
    if (source === 'tencent') {
      url = `${API_BASE}/tencent/stock/${code}?days=${TOTAL_DAYS}`;
    } else {
      url = `${API_BASE}/stock/${code}?days=${TOTAL_DAYS}&offset=${offset}&type=${assetType}`;
    }
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error('获取数据失败');
    }
    const data = await response.json();
    if (data.error) {
      throw new Error(data.error);
    }
    return data;
  } catch (error) {
    console.error('API获取失败:', error);
    return null;
  }
};

// 获取资产列表（随机选择用聚宽列表，K线数据由各源独立提供）
const fetchAssets = async (assetType) => {
  try {
    let endpoint = '';
    switch (assetType) {
      case 'stock':
        endpoint = `${API_BASE}/stocks`;
        break;
      case 'futures':
        endpoint = `${API_BASE}/futures`;
        break;
      case 'options':
        endpoint = `${API_BASE}/options`;
        break;
      default:
        endpoint = `${API_BASE}/stocks`;
    }
    const response = await fetch(endpoint);
    if (!response.ok) {
      throw new Error('获取列表失败');
    }
    const data = await response.json();
    if (data.error) {
      throw new Error(data.error);
    }
    return data;
  } catch (error) {
    console.error('获取列表失败:', error);
    return null;
  }
};

// localStorage 交易记录 key
const getTradeKey = (assetType, stockCode) => `trade_${assetType}_${stockCode}`;

// 保存交易记录到 localStorage
const saveTradeToStorage = (assetType, stockCode, tradeData) => {
  try {
    const key = getTradeKey(assetType, stockCode);
    localStorage.setItem(key, JSON.stringify(tradeData));
  } catch (e) {
    console.error('保存交易记录失败:', e);
  }
};

// 从 localStorage 加载交易记录
const loadTradeFromStorage = (assetType, stockCode) => {
  try {
    const key = getTradeKey(assetType, stockCode);
    const data = localStorage.getItem(key);
    if (data) {
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('加载交易记录失败:', e);
  }
  return null;
};

const StockChart = () => {
  const [dataSource, setDataSource] = useState('tencent'); // 数据来源：tencent, joinquant
  const [assetType, setAssetType] = useState('stock');
  const [stockCode, setStockCode] = useState('');
  const [stockName, setStockName] = useState('');
  const [inputCode, setInputCode] = useState('');
  const [error, setError] = useState('');
  const [allData, setAllData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isInitialized, setIsInitialized] = useState(false);
  const [positions, setPositions] = useState([]);
  const [totalBuyCost, setTotalBuyCost] = useState(0);
  const [totalProfit, setTotalProfit] = useState(0);
  const [sellCount, setSellCount] = useState(0);
  const [tradeReturn, setTradeReturn] = useState(null);
  const [buyPoints, setBuyPoints] = useState([]);
  const [sellPoints, setSellPoints] = useState([]);
  const [showDates, setShowDates] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playDirection, setPlayDirection] = useState('left');
  const [playSpeed, setPlaySpeed] = useState(1);

  // 新增：技术指标状态
  const [activeIndicators, setActiveIndicators] = useState([]);

  // 新增：股票搜索相关状态
  const [stockList, setStockList] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);

  // 当前价格/日期直接从 allData 派生，避免在 effect 中 setState
  const currentPrice = allData.length > 0 ? parseFloat(allData[allData.length - 1].close) : null;
  const currentDate = allData.length > 0 ? allData[allData.length - 1].day : '';

  // 前高前低从 allData 派生
  const highLowInfo = useMemo(() => {
    if (allData.length === 0) {
      return { high: null, low: null, highDate: '', lowDate: '' };
    }
    let highestIdx = 0;
    let lowestIdx = 0;
    let highestPrice = parseFloat(allData[0].high);
    let lowestPrice = parseFloat(allData[0].low);
    for (let i = 1; i < allData.length; i++) {
      const high = parseFloat(allData[i].high);
      const low = parseFloat(allData[i].low);
      if (high > highestPrice) {
        highestPrice = high;
        highestIdx = i;
      }
      if (low < lowestPrice) {
        lowestPrice = low;
        lowestIdx = i;
      }
    }
    return {
      high: highestPrice.toFixed(2),
      low: lowestPrice.toFixed(2),
      highDate: allData[highestIdx].day,
      lowDate: allData[lowestIdx].day,
    };
  }, [allData]);

  const chartRef = useRef(null);
  const chartInstance = useRef(null);
  const playIntervalRef = useRef(null);
  const isInitializingRef = useRef(false);
  const suggestionsRef = useRef(null);
  const supportLinesRef = useRef(new Set()); // 手动切换的支撑线价格集合
  const dataZoomStartRef = useRef(83.6); // 当前 dataZoom 起始百分比
  const dataZoomEndRef = useRef(100);    // 当前 dataZoom 结束百分比
  const randomZoomRef = useRef(83.6);    // 每次加载数据时的随机起始位置

  // 保存当前交易记录
  const saveTrade = useCallback(() => {
    if (!stockCode) return;
    saveTradeToStorage(assetType, stockCode, {
      positions,
      buyPoints,
      sellPoints,
      totalBuyCost,
      totalProfit,
      sellCount,
      tradeReturn,
    });
  }, [assetType, stockCode, positions, buyPoints, sellPoints, totalBuyCost, totalProfit, sellCount, tradeReturn]);

  // 加载交易记录
  const loadTrade = useCallback((code, type) => {
    const saved = loadTradeFromStorage(type, code);
    if (saved) {
      setPositions(saved.positions || []);
      setBuyPoints(saved.buyPoints || []);
      setSellPoints(saved.sellPoints || []);
      setTotalBuyCost(saved.totalBuyCost || 0);
      setTotalProfit(saved.totalProfit || 0);
      setSellCount(saved.sellCount || 0);
      setTradeReturn(saved.tradeReturn ?? null);
    } else {
      setPositions([]);
      setBuyPoints([]);
      setSellPoints([]);
      setTotalBuyCost(0);
      setTotalProfit(0);
      setSellCount(0);
      setTradeReturn(null);
    }
  }, []);

  // 清空交易记录（不保存）
  const clearTrade = useCallback(() => {
    setPositions([]);
    setBuyPoints([]);
    setSellPoints([]);
    setTotalBuyCost(0);
    setTotalProfit(0);
    setSellCount(0);
    setTradeReturn(null);
    supportLinesRef.current.clear();
  }, []);

  // dataZoom 导航（通过 dispatchAction 移动 dataZoom 窗口）
  const shiftDataZoom = useCallback((direction) => {
    const chart = chartInstance.current;
    if (!chart || allData.length === 0) return;

    const step = 100 / allData.length; // 每个数据点占的百分比
    const windowSize = dataZoomEndRef.current - dataZoomStartRef.current;
    let newStart, newEnd;

    if (direction === 'left') {
      newStart = Math.max(0, dataZoomStartRef.current - step);
      newEnd = newStart + windowSize;
    } else {
      newEnd = Math.min(100, dataZoomEndRef.current + step);
      newStart = newEnd - windowSize;
    }

    dataZoomStartRef.current = newStart;
    dataZoomEndRef.current = newEnd;

    chart.dispatchAction({
      type: 'dataZoom',
      dataZoomIndex: 0,
      start: newStart,
      end: newEnd,
    });
  }, [allData.length]);

  const navigateLeft = () => {
    if (isPlaying) return;
    shiftDataZoom('left');
  };

  const navigateRight = () => {
    if (isPlaying) return;
    shiftDataZoom('right');
  };

  // 自动播放控制
  useEffect(() => {
    if (isPlaying) {
      playIntervalRef.current = setInterval(() => {
        const atLeft = dataZoomStartRef.current <= 0;
        const atRight = dataZoomEndRef.current >= 100;
        if ((playDirection === 'left' && atLeft) || (playDirection === 'right' && atRight)) {
          setIsPlaying(false);
          return;
        }
        shiftDataZoom(playDirection);
      }, playSpeed * 1000);
    } else {
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current);
        playIntervalRef.current = null;
      }
    }
    return () => {
      if (playIntervalRef.current) {
        clearInterval(playIntervalRef.current);
        playIntervalRef.current = null;
      }
    };
  }, [isPlaying, playDirection, playSpeed, allData.length, shiftDataZoom]);

  const togglePlayRight = () => {
    if (isPlaying && playDirection === 'right') {
      setIsPlaying(false);
    } else {
      setPlayDirection('right');
      setIsPlaying(true);
    }
  };

  // 初始化图表
  useEffect(() => {
    if (chartRef.current && !chartInstance.current) {
      chartInstance.current = echarts.init(chartRef.current);

      const handleResize = () => {
        chartInstance.current?.resize();
      };
      window.addEventListener('resize', handleResize);

      return () => {
        window.removeEventListener('resize', handleResize);
        chartInstance.current?.dispose();
        chartInstance.current = null;
      };
    }
  }, []);

  // 加载股票列表（始终从聚宽获取，用于随机选择和搜索）
  useEffect(() => {
    if (assetType !== 'stock') return;
    const loadStockList = async () => {
      const assets = await fetchAssets('stock');
      if (assets && assets.length > 0) {
        setStockList(assets);
      }
    };
    loadStockList();
  }, [assetType]);

  // 初始化：随机选择一只股票
  useEffect(() => {
    if (isInitializingRef.current) return;
    isInitializingRef.current = true;

    const initRandomAsset = async () => {
      setIsLoading(true);
      const assets = await fetchAssets(assetType);

      let target;
      if (assets && assets.length > 0) {
        const randomIndex = Math.floor(Math.random() * assets.length);
        target = assets[randomIndex];
      } else {
        target = getRandomCommonStock();
      }

      console.log(`随机选择: ${target.name} (${target.code})`);
      setInputCode(target.code);
      setStockCode(target.code);
      setStockName(target.name);
      loadTrade(target.code, assetType);
      setIsInitialized(true);
    };

    initRandomAsset();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // 预加载全部数据
  useEffect(() => {
    if (!isInitialized || !stockCode) return;

    const loadAllData = async () => {
      setIsLoading(true);
      const data = await fetchAllStockData(stockCode, 100, assetType, dataSource);

      if (data && data.length > 0) {
        setAllData(data);
        // 随机起始位置（显示约60天的窗口）
        const windowPercent = 60 / data.length * 100;
        randomZoomRef.current = Math.random() * (100 - windowPercent);
        setError('');
      } else {
        setError('获取数据失败，请检查网络或代码');
        setAllData([]);
      }
      setIsLoading(false);
    };

    loadAllData();
  }, [stockCode, isInitialized, assetType, dataSource]);

  // 构建 ECharts option
  useEffect(() => {
    if (!chartInstance.current || allData.length === 0) return;

    const data = allData;
    if (data.length === 0) return;

    const name = stockName || stockCode;
    const startDate = data[0]?.day || '';
    const endDate = data[data.length - 1]?.day || '';

    const dates = data.map(item => item.day);
    const klineData = data.map(item => [
      parseFloat(item.open),
      parseFloat(item.close),
      parseFloat(item.low),
      parseFloat(item.high),
    ]);
    const volumes = data.map(item => item.volume);
    const closePrices = data.map(item => parseFloat(item.close));
    const highPrices = data.map(item => parseFloat(item.high));
    const lowPrices = data.map(item => parseFloat(item.low));

    const changePercent = closePrices.length >= 2
      ? ((closePrices[closePrices.length - 1] - closePrices[0]) / closePrices[0] * 100).toFixed(2)
      : 0;

    // 找出阶段性高点和低点
    const findLocalExtremes = (windowSize = 3) => {
      const highs = [];
      const lows = [];
      for (let i = windowSize; i < data.length - windowSize; i++) {
        let isHigh = true;
        let isLow = true;
        for (let j = i - windowSize; j <= i + windowSize; j++) {
          if (j === i) continue;
          if (highPrices[j] >= highPrices[i]) isHigh = false;
          if (lowPrices[j] <= lowPrices[i]) isLow = false;
        }
        if (isHigh) highs.push({ idx: i, price: highPrices[i] });
        if (isLow) lows.push({ idx: i, price: lowPrices[i] });
      }
      return { highs, lows };
    };

    const extremes = findLocalExtremes(3);

    // === 计算技术指标 ===
    const hasMA = activeIndicators.includes('MA');
    const hasEXPMA = activeIndicators.includes('EXPMA');
    const hasSUPPORT = activeIndicators.includes('SUPPORT');
    const hasMACD = activeIndicators.includes('MACD');
    const hasKDJ = activeIndicators.includes('KDJ');
    const hasRSI = activeIndicators.includes('RSI');

    // 需要从 allData 中取更多数据来计算指标（指标需要前面的数据）
    const allClosePrices = allData.map(item => parseFloat(item.close));
    const allHighPrices = allData.map(item => parseFloat(item.high));
    const allLowPrices = allData.map(item => parseFloat(item.low));

    // 在 allData 上计算指标，再切片
    let maData = {};
    let expmaData = {};
    let macdData = { dif: [], dea: [], macd: [] };
    let kdjData = { k: [], d: [], j: [] };
    let rsiData = {};

    if (hasMA) {
      maData = calcMA(allClosePrices, [5, 10, 20, 60]);
    }
    if (hasEXPMA) {
      expmaData = calcEXPMA(allClosePrices, [7, 14]);
    }
    if (hasMACD) {
      macdData = calcMACD(allClosePrices);
    }
    if (hasKDJ) {
      kdjData = calcKDJ(allHighPrices, allLowPrices, allClosePrices);
    }
    if (hasRSI) {
      rsiData = calcRSI(allClosePrices, [6, 12, 24]);
    }

    // === 动态构建 grid 布局 ===
    const grids = [
      { left: '10%', right: '8%', top: '18%', height: '35%' }, // K线主图 [0]
      { left: '10%', right: '8%', top: '58%', height: '10%' }, // 成交量 [1]
    ];
    const xAxes = [
      {
        type: 'category', data: dates, boundaryGap: false,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { show: showDates, color: '#666' },
        splitLine: { show: false },
      },
      {
        type: 'category', gridIndex: 1, data: dates, boundaryGap: false,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { show: false },
        splitLine: { show: false },
      },
    ];
    const yAxes = [
      {
        scale: true,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { color: '#666' },
        splitLine: { lineStyle: { color: '#eee' } },
      },
      {
        scale: true, gridIndex: 1, splitNumber: 2,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { color: '#666', formatter: v => (v / 10000).toFixed(0) + '万' },
        splitLine: { lineStyle: { color: '#eee' } },
      },
    ];

    // 计算指标子图的起始 top
    let indicatorTop = 73;
    const indicatorHeight = 13;
    const indicatorGap = 1;
    const indicatorGridIndices = {};

    if (hasMACD) {
      const gridIdx = grids.length;
      indicatorGridIndices.MACD = gridIdx;
      grids.push({ left: '10%', right: '8%', top: `${indicatorTop}%`, height: `${indicatorHeight}%` });
      xAxes.push({
        type: 'category', gridIndex: gridIdx, data: dates, boundaryGap: false,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { show: false },
        splitLine: { show: false },
      });
      yAxes.push({
        scale: true, gridIndex: gridIdx, splitNumber: 2,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { color: '#666', fontSize: 10 },
        splitLine: { lineStyle: { color: '#eee' } },
      });
      indicatorTop += indicatorHeight + indicatorGap;
    }
    if (hasKDJ) {
      const gridIdx = grids.length;
      indicatorGridIndices.KDJ = gridIdx;
      grids.push({ left: '10%', right: '8%', top: `${indicatorTop}%`, height: `${indicatorHeight}%` });
      xAxes.push({
        type: 'category', gridIndex: gridIdx, data: dates, boundaryGap: false,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { show: false },
        splitLine: { show: false },
      });
      yAxes.push({
        scale: true, gridIndex: gridIdx, splitNumber: 2,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { color: '#666', fontSize: 10 },
        splitLine: { lineStyle: { color: '#eee' } },
      });
      indicatorTop += indicatorHeight + indicatorGap;
    }
    if (hasRSI) {
      const gridIdx = grids.length;
      indicatorGridIndices.RSI = gridIdx;
      grids.push({ left: '10%', right: '8%', top: `${indicatorTop}%`, height: `${indicatorHeight}%` });
      xAxes.push({
        type: 'category', gridIndex: gridIdx, data: dates, boundaryGap: false,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { show: false },
        splitLine: { show: false },
      });
      yAxes.push({
        scale: true, gridIndex: gridIdx, splitNumber: 2,
        axisLine: { lineStyle: { color: '#ccc' } },
        axisLabel: { color: '#666', fontSize: 10 },
        splitLine: { lineStyle: { color: '#eee' } },
      });
      indicatorTop += indicatorHeight + indicatorGap;
    }

    // 动态调整图表容器高度
    const totalHeight = Math.max(500, indicatorTop * 5.5);
    if (chartRef.current) {
      chartRef.current.style.height = `${totalHeight}px`;
      chartInstance.current.resize();
    }

    // 构建 series
    const series = [
      {
        name: 'K线',
        type: 'candlestick',
        data: klineData,
        itemStyle: {
          color: '#e74c3c',
          color0: '#2ecc71',
          borderColor: '#e74c3c',
          borderColor0: '#2ecc71',
        },
        markLine: (hasSUPPORT || supportLinesRef.current.size > 0) ? (() => {
          const activeSet = supportLinesRef.current;
          const hasActive = activeSet.size > 0;
          const lineData = [];
          for (const item of extremes.highs) {
            if (!hasActive || activeSet.has(item.price)) {
              lineData.push({
                yAxis: item.price,
                label: {
                  show: true,
                  position: 'insideEndTop',
                  formatter: item.price.toFixed(2),
                  color: '#e74c3c',
                  fontSize: 10,
                },
                lineStyle: { color: 'rgba(231, 76, 60, 0.5)' },
              });
            }
          }
          for (const item of extremes.lows) {
            if (!hasActive || activeSet.has(item.price)) {
              lineData.push({
                yAxis: item.price,
                label: {
                  show: true,
                  position: 'insideEndBottom',
                  formatter: item.price.toFixed(2),
                  color: '#2ecc71',
                  fontSize: 10,
                },
                lineStyle: { color: 'rgba(46, 204, 113, 0.5)' },
              });
            }
          }
          return { silent: true, symbol: 'none', lineStyle: { type: 'dashed', width: 1 }, data: lineData, animation: false };
        })() : undefined,
        markPoint: {
          symbol: 'circle',
          symbolSize: 12,
          data: [
            ...extremes.highs.map(item => ({
              coord: [item.idx, item.price],
              value: item.price.toFixed(2),
              itemStyle: { color: '#e74c3c' },
              label: { show: true, position: 'top', formatter: '{c}', color: '#e74c3c', fontSize: 10 },
            })),
            ...extremes.lows.map(item => ({
              coord: [item.idx, item.price],
              value: item.price.toFixed(2),
              itemStyle: { color: '#2ecc71' },
              label: { show: true, position: 'bottom', formatter: '{c}', color: '#2ecc71', fontSize: 10 },
            })),
            ...buyPoints.map(point => {
              const idx = dates.indexOf(point.date);
              if (idx === -1) return null;
              return {
                coord: [idx, lowPrices[idx]],
                value: '买',
                symbol: 'triangle',
                symbolSize: 15,
                symbolRotate: 0,
                itemStyle: { color: '#e74c3c' },
                label: { show: true, position: 'bottom', formatter: '买', color: '#fff', fontSize: 10 },
              };
            }).filter(Boolean),
            ...sellPoints.map(point => {
              const idx = dates.indexOf(point.date);
              if (idx === -1) return null;
              return {
                coord: [idx, highPrices[idx]],
                value: '卖',
                symbol: 'triangle',
                symbolSize: 15,
                symbolRotate: 180,
                itemStyle: { color: '#2ecc71' },
                label: { show: true, position: 'top', formatter: '卖', color: '#fff', fontSize: 10 },
              };
            }).filter(Boolean),
          ],
        },
      },
      {
        name: '成交量',
        type: 'bar',
        xAxisIndex: 1,
        yAxisIndex: 1,
        data: volumes,
        itemStyle: {
          color: function (params) {
            const idx = params.dataIndex;
            if (idx === 0) return '#e74c3c';
            return klineData[idx][1] >= klineData[idx][0] ? '#e74c3c' : '#2ecc71';
          },
        },
      },
    ];

    // MA 均线 series（叠加在主图上）
    if (hasMA) {
      const maColors = { ma5: '#f39c12', ma10: '#3498db', ma20: '#9b59b6', ma60: '#1abc9c' };
      const maNames = { ma5: 'MA5', ma10: 'MA10', ma20: 'MA20', ma60: 'MA60' };
      for (const [key, data_] of Object.entries(maData)) {
        series.push({
          name: maNames[key],
          type: 'line',
          data: data_,
          smooth: true,
          lineStyle: { width: 1 },
          itemStyle: { color: maColors[key] },
          symbol: 'none',
        });
      }
    }

    // EXPMA 指数移动平均线 series（叠加在主图上）
    if (hasEXPMA) {
      const expmaColors = { expma7: '#e74c3c', expma14: '#3498db' };
      const expmaNames = { expma7: 'EXPMA7', expma14: 'EXPMA14' };
      for (const [key, data_] of Object.entries(expmaData)) {
        series.push({
          name: expmaNames[key],
          type: 'line',
          data: data_,
          lineStyle: { width: 1.5 },
          itemStyle: { color: expmaColors[key] },
          symbol: 'none',
        });
      }
    }

    // MACD series
    if (hasMACD && indicatorGridIndices.MACD !== undefined) {
      const gIdx = indicatorGridIndices.MACD;
      series.push(
        {
          name: 'DIF',
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: macdData.dif,
          lineStyle: { width: 1 },
          itemStyle: { color: '#3498db' },
          symbol: 'none',
        },
        {
          name: 'DEA',
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: macdData.dea,
          lineStyle: { width: 1 },
          itemStyle: { color: '#e67e22' },
          symbol: 'none',
        },
        {
          name: 'MACD',
          type: 'bar',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: macdData.macd,
          itemStyle: {
            color: function (params) {
              return params.data >= 0 ? '#e74c3c' : '#2ecc71';
            },
          },
        }
      );
    }

    // KDJ series
    if (hasKDJ && indicatorGridIndices.KDJ !== undefined) {
      const gIdx = indicatorGridIndices.KDJ;
      series.push(
        {
          name: 'K',
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: kdjData.k,
          lineStyle: { width: 1 },
          itemStyle: { color: '#3498db' },
          symbol: 'none',
        },
        {
          name: 'D',
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: kdjData.d,
          lineStyle: { width: 1 },
          itemStyle: { color: '#e67e22' },
          symbol: 'none',
        },
        {
          name: 'J',
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: kdjData.j,
          lineStyle: { width: 1 },
          itemStyle: { color: '#9b59b6' },
          symbol: 'none',
        }
      );
    }

    // RSI series
    if (hasRSI && indicatorGridIndices.RSI !== undefined) {
      const gIdx = indicatorGridIndices.RSI;
      const rsiColors = { rsi6: '#3498db', rsi12: '#e67e22', rsi24: '#9b59b6' };
      const rsiNames = { rsi6: 'RSI6', rsi12: 'RSI12', rsi24: 'RSI24' };
      for (const [key, data_] of Object.entries(rsiData)) {
        series.push({
          name: rsiNames[key],
          type: 'line',
          xAxisIndex: gIdx,
          yAxisIndex: gIdx,
          data: data_,
          lineStyle: { width: 1 },
          itemStyle: { color: rsiColors[key] },
          symbol: 'none',
        });
      }
    }

    // 构建 legend
    const legendData = ['K线', '成交量'];
    if (hasMA) legendData.push('MA5', 'MA10', 'MA20', 'MA60');
    if (hasEXPMA) legendData.push('EXPMA7', 'EXPMA14');
    if (hasMACD) legendData.push('DIF', 'DEA', 'MACD');
    if (hasKDJ) legendData.push('K', 'D', 'J');
    if (hasRSI) legendData.push('RSI6', 'RSI12', 'RSI24');

    const xAxisIndices = [];
    for (let i = 0; i < xAxes.length; i++) xAxisIndices.push(i);

    const option = {
      title: {
        text: `${name} (${stockCode})`,
        subtext: `${showDates ? `${startDate} ~ ${endDate} | ` : ''}涨跌幅: ${changePercent > 0 ? '+' : ''}${changePercent}%`,
        left: 'center',
        top: 10,
        textStyle: { color: '#333', fontSize: 20 },
        subtextStyle: {
          color: parseFloat(changePercent) >= 0 ? '#e74c3c' : '#2ecc71',
          fontSize: 14,
        },
      },
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        backgroundColor: 'rgba(255, 255, 255, 0.9)',
        borderColor: '#ccc',
        borderWidth: 1,
        textStyle: { color: '#333' },
        formatter: function (params) {
          if (!params || !params[0]) return '';
          const date = params[0].axisValue;
          const kline = params[0];
          const volume = params[1];
          const idx = kline.dataIndex;

          if (!kline.data) return '';
          const open = parseFloat(data[idx].open);
          const close = parseFloat(data[idx].close);
          const low = parseFloat(data[idx].low);
          const high = parseFloat(data[idx].high);
          const change = ((close - open) / open * 100).toFixed(2);
          const changeColor = close >= open ? '#e74c3c' : '#2ecc71';
          const volumeStr = volume && volume.data ? (volume.data / 10000).toFixed(0) + '万' : '--';

          let html = `
            <div style="padding: 10px;">
              <div style="font-weight: bold; margin-bottom: 8px;">${date}</div>
              <div>开盘: <span style="color: #333;">${open}</span></div>
              <div>收盘: <span style="color: ${changeColor};">${close}</span></div>
              <div>最低: <span style="color: #2ecc71;">${low}</span></div>
              <div>最高: <span style="color: #e74c3c;">${high}</span></div>
              <div>涨跌: <span style="color: ${changeColor};">${change > 0 ? '+' : ''}${change}%</span></div>
              <div>成交量: <span style="color: #3498db;">${volumeStr}</span></div>`;

          // 添加指标数据到 tooltip
          for (let p = 2; p < params.length; p++) {
            const param = params[p];
            if (param.data !== null && param.data !== undefined) {
              html += `<div>${param.seriesName}: <span style="color: ${param.color};">${param.data}</span></div>`;
            }
          }

          html += `</div>`;
          return html;
        },
      },
      legend: {
        data: legendData,
        top: 50,
        textStyle: { color: '#666', fontSize: 11 },
      },
      grid: grids,
      xAxis: xAxes,
      yAxis: yAxes,
      dataZoom: [
        {
          type: 'inside',
          xAxisIndex: xAxisIndices,
          start: randomZoomRef.current,
          end: randomZoomRef.current + 60 / data.length * 100,
        },
      ],
      series,
    };

    // 同步 dataZoom ref 初始值
    const initStart = randomZoomRef.current;
    const initEnd = initStart + 60 / data.length * 100;
    dataZoomStartRef.current = initStart;
    dataZoomEndRef.current = initEnd;

    // 监听 dataZoom 事件，同步 ref（用户拖拽时更新）
    chartInstance.current.off('dataZoom');
    chartInstance.current.on('dataZoom', () => {
      const opt = chartInstance.current.getOption();
      if (opt.dataZoom && opt.dataZoom[0]) {
        dataZoomStartRef.current = opt.dataZoom[0].start;
        dataZoomEndRef.current = opt.dataZoom[0].end;
      }
    });

    // 点击前高前低点切换支撑线（用 zr 全局事件，不依赖 series 点击）
    chartInstance.current.getZr().off('click');
    {
      chartInstance.current.getZr().on('click', (e) => {
        if (e.event.button !== 0) return; // 仅左键
        const mx = e.event.offsetX;
        const my = e.event.offsetY;
        const chart = chartInstance.current;

        let nearest = null;
        let minDist = Infinity;

        for (const item of extremes.highs) {
          const px = chart.convertToPixel({ gridIndex: 0 }, [item.idx, item.price]);
          const dist = Math.sqrt((mx - px[0]) ** 2 + (my - px[1]) ** 2);
          if (dist < minDist) { minDist = dist; nearest = item; }
        }
        for (const item of extremes.lows) {
          const px = chart.convertToPixel({ gridIndex: 0 }, [item.idx, item.price]);
          const dist = Math.sqrt((mx - px[0]) ** 2 + (my - px[1]) ** 2);
          if (dist < minDist) { minDist = dist; nearest = item; }
        }

        if (nearest && minDist < 20) {
          const activeSet = supportLinesRef.current;
          if (activeSet.has(nearest.price)) {
            activeSet.delete(nearest.price);
          } else {
            activeSet.add(nearest.price);
          }

          const lineData = [];
          for (const item of extremes.highs) {
            if (activeSet.has(item.price)) {
              lineData.push({
                yAxis: item.price,
                label: { show: true, position: 'insideEndTop', formatter: item.price.toFixed(2), color: '#e74c3c', fontSize: 10 },
                lineStyle: { color: 'rgba(231, 76, 60, 0.5)' },
              });
            }
          }
          for (const item of extremes.lows) {
            if (activeSet.has(item.price)) {
              lineData.push({
                yAxis: item.price,
                label: { show: true, position: 'insideEndBottom', formatter: item.price.toFixed(2), color: '#2ecc71', fontSize: 10 },
                lineStyle: { color: 'rgba(46, 204, 113, 0.5)' },
              });
            }
          }

          chart.setOption({
            series: [{
              name: 'K线',
              markLine: { silent: true, symbol: 'none', lineStyle: { type: 'dashed', width: 1 }, data: lineData, animation: false, animationDuration: 0 },
            }],
          });
        }
      });
    }

    requestAnimationFrame(() => {
      if (chartInstance.current) {
        chartInstance.current.setOption(option, true);
      }
    });
  }, [allData, stockCode, buyPoints, sellPoints, showDates, activeIndicators, stockName]);

  // 交易操作后自动保存
  useEffect(() => {
    if (isInitialized && stockCode) {
      saveTrade();
    }
  }, [positions, buyPoints, sellPoints, totalBuyCost, totalProfit, sellCount, tradeReturn, isInitialized, stockCode, saveTrade]);

  // 搜索过滤
  const handleInputChange = (e) => {
    const value = e.target.value;
    setInputCode(value);

    if (value.trim() && stockList.length > 0) {
      const query = value.trim().toLowerCase();
      const filtered = stockList.filter(item =>
        item.code.startsWith(query) ||
        item.name.toLowerCase().includes(query) ||
        getPinyinInitials(item.name).startsWith(query)
      ).slice(0, 20);
      setSuggestions(filtered);
      setShowSuggestions(filtered.length > 0);
    } else {
      setSuggestions([]);
      setShowSuggestions(false);
    }
  };

  // 选择搜索建议
  const handleSelectSuggestion = (item) => {
    setShowSuggestions(false);
    setSuggestions([]);
    quickSelect(item.code, item.name);
  };

  // 点击外部关闭下拉
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (suggestionsRef.current && !suggestionsRef.current.contains(e.target)) {
        setShowSuggestions(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // 切换技术指标
  const toggleIndicator = (indicator) => {
    setActiveIndicators(prev => {
      if (prev.includes(indicator)) {
        return prev.filter(i => i !== indicator);
      }
      return [...prev, indicator];
    });
  };

  // 处理代码提交
  // 切换数据来源
  const handleDataSourceChange = async (newSource) => {
    setDataSource(newSource);
    setIsInitialized(false);
    isInitializingRef.current = false;
    setAllData([]);
    setStockCode('');
    setStockName('');
    setInputCode('');
    setStockList([]);

    // 腾讯源只支持股票
    if (newSource === 'tencent' && assetType !== 'stock') {
      setAssetType('stock');
    }

    setIsLoading(true);
    const assets = await fetchAssets('stock');

    let target;
    if (assets && assets.length > 0) {
      const randomIndex = Math.floor(Math.random() * assets.length);
      target = assets[randomIndex];
    } else {
      target = getRandomCommonStock();
    }

    setInputCode(target.code);
    setStockCode(target.code);
    setStockName(target.name);
    clearTrade();
    loadTrade(target.code, 'stock');
    setError('');

    setIsInitialized(true);
    isInitializingRef.current = true;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setShowSuggestions(false);
    const code = inputCode.trim();

    let isValid = false;
    if (assetType === 'stock') {
      isValid = /^\d{6}$/.test(code);
    } else {
      isValid = code.length > 0;
    }

    if (isValid) {
      setStockCode(code);
      setError('');
      clearTrade();
      // 加载该股票的交易记录
      loadTrade(code, assetType);
      try {
        const nameUrl = dataSource === 'tencent'
          ? `${API_BASE}/tencent/stock/name/${code}`
          : `${API_BASE}/stock/name/${code}?type=${assetType}`;
        const response = await fetch(nameUrl);
        if (response.ok) {
          const data = await response.json();
          setStockName(data.name || code);
        }
      } catch {
        setStockName(code);
      }
    } else {
      setError(assetType === 'stock' ? '请输入有效的6位股票代码' : '请输入有效的代码');
    }
  };

  // 快速选择股票
  const quickSelect = (code, name) => {
    setInputCode(code);
    setStockCode(code);
    setStockName(name);
    clearTrade();
    loadTrade(code, assetType);
  };

  // 切换资产（随机选择新资产）
  const switchAsset = async () => {
    setIsLoading(true);
    const assets = await fetchAssets(assetType);

    let target;
    if (assets && assets.length > 0) {
      const randomIndex = Math.floor(Math.random() * assets.length);
      target = assets[randomIndex];
    } else {
      target = getRandomCommonStock();
    }

    console.log(`切换: ${target.name} (${target.code})`);
    setInputCode(target.code);
    setStockCode(target.code);
    setStockName(target.name);
    clearTrade();
    loadTrade(target.code, assetType);
    setError('');
  };

  // 切换资产类型
  const handleAssetTypeChange = async (newType) => {
    setAssetType(newType);
    setIsInitialized(false);
    isInitializingRef.current = false;
    setAllData([]);
    setStockCode('');
    setStockName('');
    setInputCode('');
    if (newType !== 'stock') {
      setStockList([]);
    }

    setIsLoading(true);
    const assets = await fetchAssets(newType, dataSource);

    if (assets && assets.length > 0) {
      const randomIndex = Math.floor(Math.random() * assets.length);
      const randomAsset = assets[randomIndex];
      console.log(`切换类型，随机选择: ${randomAsset.name} (${randomAsset.code})`);

      setInputCode(randomAsset.code);
      setStockName(randomAsset.name);
      setStockCode(randomAsset.code);
      clearTrade();
      loadTrade(randomAsset.code, newType);
      setError('');
    } else {
      setError(`${newType === 'futures' ? '期货' : '期权'}数据获取失败，可能需要聚宽专业版权限`);
      setIsLoading(false);
    }
    setIsInitialized(true);
    isInitializingRef.current = true;
  };

  // 买入
  const handleBuy = () => {
    if (currentPrice && currentDate) {
      setPositions(prev => [...prev, { price: currentPrice, date: currentDate }]);
      setTotalBuyCost(prev => prev + currentPrice);
      setBuyPoints(prev => [...prev, { date: currentDate, price: currentPrice }]);
    }
  };

  // 卖出
  const handleSell = () => {
    if (positions.length > 0 && currentPrice && currentDate) {
      const sellPosition = positions[0];
      const newPositions = [...positions];
      newPositions.shift();

      const tradeProfit = currentPrice - sellPosition.price;

      setPositions(newPositions);
      setTotalProfit(prev => prev + tradeProfit);
      setSellCount(prev => prev + 1);
      setSellPoints(prev => [...prev, { date: currentDate, price: currentPrice }]);

      if (newPositions.length === 0) {
        const totalProfitValue = totalProfit + tradeProfit;
        const returnRate = (totalProfitValue / totalBuyCost * 100).toFixed(2);
        setTradeReturn(returnRate);
      }
    }
  };

  // 重置交易
  const resetTrade = () => {
    setPositions([]);
    setTotalBuyCost(0);
    setTotalProfit(0);
    setSellCount(0);
    setTradeReturn(null);
    // 清除 localStorage 中的记录
    if (stockCode) {
      const key = getTradeKey(assetType, stockCode);
      localStorage.removeItem(key);
    }
  };

  const currentHoldingsCost = positions.reduce((sum, p) => sum + p.price, 0);
  const avgBuyPrice = positions.length > 0
    ? (currentHoldingsCost / positions.length).toFixed(2)
    : null;

  // 指标配置
  const indicatorOptions = [
    { key: 'MA', label: 'MA均线' },
    { key: 'EXPMA', label: 'EXPMA' },
    { key: 'SUPPORT', label: '支撑线' },
    { key: 'MACD', label: 'MACD' },
    { key: 'KDJ', label: 'KDJ' },
    { key: 'RSI', label: 'RSI' },
  ];

  return (
    <div className="stock-chart-container">
      <div className="header">
        <h1>📈 K线走势图</h1>
        {isLoading && <div className="loading-indicator">加载数据中...</div>}
        <form onSubmit={handleSubmit} className="search-form">
          <select
            value={dataSource}
            onChange={(e) => handleDataSourceChange(e.target.value)}
            className="asset-type-select"
          >
            <option value="tencent">腾讯</option>
            <option value="joinquant">聚宽</option>
          </select>
          <select
            value={assetType}
            onChange={(e) => handleAssetTypeChange(e.target.value)}
            className="asset-type-select"
          >
            <option value="stock">股票</option>
            {dataSource === 'joinquant' && <option value="futures">期货</option>}
            {dataSource === 'joinquant' && <option value="options">期权</option>}
          </select>
          <div className="search-wrapper" ref={suggestionsRef}>
            <input
              type="text"
              value={inputCode}
              onChange={handleInputChange}
              onFocus={() => {
                if (suggestions.length > 0) setShowSuggestions(true);
              }}
              placeholder={assetType === 'stock' ? '输入代码或名称搜索' : '输入代码'}
              className="stock-input"
            />
            {showSuggestions && suggestions.length > 0 && (
              <div className="suggestions-dropdown">
                {suggestions.map((item, idx) => (
                  <div
                    key={idx}
                    className="suggestion-item"
                    onMouseDown={() => handleSelectSuggestion(item)}
                  >
                    <span className="suggestion-code">{item.code}</span>
                    <span className="suggestion-name">{item.name}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <button type="submit" className="search-btn">查询</button>
        </form>
        {error && <div className="error-message">{error}</div>}
      </div>

      <div className="quick-select">
        {assetType === 'stock' && (
          <>
            <span>快速选择:</span>
            <button onClick={() => quickSelect('600519', '贵州茅台')}>贵州茅台</button>
            <button onClick={() => quickSelect('000001', '平安银行')}>平安银行</button>
            <button onClick={() => quickSelect('000002', '万科A')}>万科A</button>
            <button onClick={() => quickSelect('600036', '招商银行')}>招商银行</button>
            <button onClick={() => quickSelect('601318', '中国平安')}>中国平安</button>
            <button onClick={() => quickSelect('000858', '五粮液')}>五粮液</button>
            <span className="divider">|</span>
          </>
        )}
        <button onClick={switchAsset} className="switch-btn">
          切换{assetType === 'stock' ? '股票' : assetType === 'futures' ? '期货' : '期权'}
        </button>
        <span className="divider">|</span>
        <label className="toggle-label">
          <input
            type="checkbox"
            checked={showDates}
            onChange={(e) => setShowDates(e.target.checked)}
          />
          显示日期
        </label>
      </div>

      {/* 技术指标切换面板 */}
      <div className="indicator-panel">
        <span className="indicator-label">技术指标:</span>
        {indicatorOptions.map(opt => (
          <label key={opt.key} className="indicator-toggle">
            <input
              type="checkbox"
              checked={activeIndicators.includes(opt.key)}
              onChange={() => toggleIndicator(opt.key)}
            />
            {opt.label}
          </label>
        ))}
      </div>

      <div className="chart-wrapper">
        <div className="chart-navigation">
          <button
            className="nav-btn nav-left"
            onClick={navigateLeft}
            disabled={isPlaying}
            title="查看更早的数据"
          >
            ◀
          </button>
          <div ref={chartRef} className="chart"></div>
          <div className="nav-btn-wrapper">
            <button
              className={`nav-btn nav-play nav-play-right ${isPlaying && playDirection === 'right' ? 'playing' : ''}`}
              onClick={togglePlayRight}
              title={isPlaying && playDirection === 'right' ? '暂停' : '向右自动播放'}
            >
              {isPlaying && playDirection === 'right' ? '暂停' : '播放'}
            </button>
            <div className="speed-control">
              <input
                type="number"
                value={playSpeed}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  if (!isNaN(val)) {
                    setPlaySpeed(Math.max(0.5, Math.min(5, val)));
                  }
                }}
                step="0.5"
                min="0.5"
                max="5"
                className="speed-input"
              />
              <span className="speed-label">秒</span>
            </div>
          </div>
          <button
            className="nav-btn nav-right"
            onClick={navigateRight}
            disabled={isPlaying}
            title="查看更新的数据"
          >
            ▶
          </button>
        </div>
      </div>

      <div className="info-panel">
        <div className="info-item">
          <span className="label">当前{assetType === 'stock' ? '股票' : assetType === 'futures' ? '期货' : '期权'}</span>
          <span className="value">{stockName || stockCode}</span>
        </div>
        <div className="info-item">
          <span className="label">代码</span>
          <span className="value">{stockCode}</span>
        </div>
        <div className="info-item high">
          <span className="label">前高</span>
          <span className="value">{highLowInfo.high || '--'}</span>
          {showDates && <span className="date">{highLowInfo.highDate || ''}</span>}
        </div>
        <div className="info-item low">
          <span className="label">前低</span>
          <span className="value">{highLowInfo.low || '--'}</span>
          {showDates && <span className="date">{highLowInfo.lowDate || ''}</span>}
        </div>
        <div className="info-item">
          <span className="label">数据周期</span>
          <span className="value">
            {showDates ? `${allData[0]?.day || ''} ~ ${allData[allData.length - 1]?.day || ''}` : `${allData.length}天`}
          </span>
        </div>
      </div>

      <div className="trade-panel">
        <div className="trade-buttons">
          <button className="trade-btn buy-btn" onClick={handleBuy}>买入</button>
          <button className="trade-btn sell-btn" onClick={handleSell} disabled={positions.length === 0}>卖出</button>
          <button className="trade-btn reset-btn" onClick={resetTrade}>重置</button>
        </div>
        <div className="trade-info">
          <div className="trade-item">
            <span className="label">收盘价</span>
            <span className="value">{currentPrice ? currentPrice.toFixed(2) : '--'}</span>
            {showDates && <span className="date">{currentDate || ''}</span>}
          </div>
          <div className="trade-item">
            <span className="label">持仓数量</span>
            <span className="value">{positions.length}</span>
          </div>
          <div className="trade-item">
            <span className="label">平均成本</span>
            <span className="value buy-color">{avgBuyPrice || '--'}</span>
          </div>
          <div className="trade-item">
            <span className="label">持仓成本</span>
            <span className="value">{currentHoldingsCost > 0 ? currentHoldingsCost.toFixed(2) : '--'}</span>
          </div>
          <div className="trade-item">
            <span className="label">已卖出</span>
            <span className="value sell-color">{sellCount}</span>
          </div>
          <div className="trade-item">
            <span className="label">收益率</span>
            <span className={`value ${tradeReturn >= 0 ? 'profit' : 'loss'}`}>
              {tradeReturn !== null ? `${tradeReturn >= 0 ? '+' : ''}${tradeReturn}%` : '--'}
            </span>
          </div>
        </div>
      </div>

      <div className="usage-tips">
        <h3>使用说明</h3>
        <ul>
          <li>通过下拉框选择资产类型：股票、期货、期权</li>
          <li>股票支持代码和名称搜索，自动补全</li>
          <li>鼠标滚轮可以缩放图表，鼠标左右拖拽主图可平移查看历史数据</li>
          <li>🔴 红点标记阶段性高点，🟢 绿点标记阶段性低点，点击可切换支撑虚线</li>
          <li>勾选技术指标（MA/MACD/KDJ/RSI）显示对应分析线</li>
          <li>点击"买入"按当前收盘价买入一个单位，可多次买入</li>
          <li>点击"卖出"按当前收盘价卖出一个单位（先进先出）</li>
          <li>交易记录自动保存，刷新页面不丢失</li>
        </ul>
      </div>
    </div>
  );
};

export default StockChart;
