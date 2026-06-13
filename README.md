# 📈 股票 K 线分析系统

基于 React + ECharts + Python Flask 的股票、期货、期权 K 线图表分析工具，支持多数据源、技术指标叠加、交易模拟复盘。

## ✨ 功能特性

- **多资产支持**：股票、期货、期权
- **双数据源**：
  - 腾讯财经（股票，无需账号）
  - 聚宽（股票/期货/期权，需账号）
- **技术指标**：MA、EXPMA、MACD、KDJ、RSI、支撑线
- **交互式图表**：缩放、平移、自动播放、前高前低标记
- **交易模拟**：买入/卖出、持仓成本、收益率计算、localStorage 持久化
- **智能搜索**：代码 / 名称 / 拼音首字母搜索补全

## 🛠 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 19 + Vite 8 + ECharts 6 |
| 后端 | Python 3 + Flask + Flask-CORS |
| 数据 | 腾讯财经 API、聚宽 jqdatasdk |

## 🚀 快速开始

### 1. 克隆项目

```bash
git clone git@github.com:kipp0220/stock-chart.git
cd stock-chart
```

### 2. 启动前端

```bash
npm install
npm run dev
```

前端默认运行在 http://localhost:5173

### 3. 启动后端

```bash
cd server
pip install -r requirements.txt

# 如需使用聚宽数据源，创建 .env 文件
cp .env.example .env
# 编辑 .env 填入聚宽账号密码

python app.py
```

后端默认运行在 http://localhost:5001

## ⚙️ 配置说明

后端通过环境变量读取聚宽账号，优先从 `server/.env` 加载。

```bash
# server/.env
JQ_USERNAME=your_joinquant_username
JQ_PASSWORD=your_joinquant_password
```

`.env` 已被 `.gitignore` 忽略，不会提交到仓库。**切勿将真实凭据硬编码到代码中。**

## 📡 API 接口

| 方法 | 接口 | 说明 | 数据源 |
|------|------|------|--------|
| GET | `/api/tencent/stock/<code>` | 获取股票 K 线数据 | 腾讯 |
| GET | `/api/tencent/stock/name/<code>` | 获取股票名称 | 腾讯 |
| GET | `/api/stock/<code>` | 获取资产 K 线数据 | 聚宽 |
| GET | `/api/stock/name/<code>` | 获取资产名称 | 聚宽 |
| GET | `/api/stocks` | 获取 A 股列表 | 聚宽 |
| GET | `/api/futures` | 获取期货合约列表 | 聚宽 |
| GET | `/api/options` | 获取期权合约列表 | 聚宽 |

## 📊 使用说明

1. 打开前端页面后，默认随机加载一只股票
2. 在顶部搜索框输入代码或名称，支持拼音首字母搜索
3. 勾选技术指标面板中的选项，可叠加 MA、MACD、KDJ、RSI 等
4. 点击图表上的 🔴 高点 / 🟢 低点，可切换支撑虚线
5. 使用左右按钮或自动播放查看历史数据
6. 点击「买入」/「卖出」进行模拟交易，记录自动保存到浏览器本地

## 🎯 数据源说明

### 腾讯财经
- 优点：无需账号，A 股数据稳定
- 缺点：仅支持股票，无法获取完整股票列表

### 聚宽
- 优点：支持股票、期货、期权，数据完整
- 缺点：需要账号，试用/付费账号可能有过期限制

> 如果聚宽账号过期，系统会自动使用本地缓存的股票列表，但实时数据无法获取。

## 🧮 交易模拟规则

- **买入**：按当前收盘价买入 1 个单位，可多次买入
- **卖出**：按当前收盘价卖出 1 个单位，先进先出（FIFO）
- **收益率**：全部仓位卖出后计算 `(总盈利 / 总成本) × 100%`
- **持久化**：交易记录保存在浏览器 localStorage，按 `trade_<类型>_<代码>` 键存储

## 🔧 常见问题

### 后端启动时报 `urllib3` SSL 警告

系统 Python 使用 LibreSSL，urllib3 v2 会有兼容性警告，不影响功能。如需消除，可升级 Python 或使用 OpenSSL 编译的 Python。

### 聚宽接口返回「账号已过期」

表示聚宽账号已过期或没有 SDK 调用权限，需要续费或申请。腾讯数据源不受影响。

### 前端搜索无结果

聚宽源的股票列表接口失败后，系统会使用内置的常用股票列表。确认后端已启动且网络正常。

## 🔒 安全说明

- 聚宽凭据通过环境变量 / `.env` 配置
- `.env` 文件已加入 `.gitignore`
- 历史提交中的硬编码凭据已通过 `git filter-repo` 清理并强制推送

## 📄 许可证

MIT
