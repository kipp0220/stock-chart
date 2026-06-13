from flask import Flask, jsonify, request
from flask_cors import CORS
import jqdatasdk as jq
import pandas as pd
import requests
import os
import json

# 本地开发时优先从 .env 文件加载环境变量
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# 本地缓存目录
CACHE_DIR = os.path.join(os.path.dirname(__file__), 'data')
os.makedirs(CACHE_DIR, exist_ok=True)

app = Flask(__name__)
CORS(app)

# 聚宽账号认证（通过环境变量配置，切勿硬编码）
JQ_USERNAME = os.environ.get('JQ_USERNAME')
JQ_PASSWORD = os.environ.get('JQ_PASSWORD')

_authenticated = False

def save_cache(filename, data):
    """保存列表到本地缓存"""
    try:
        path = os.path.join(CACHE_DIR, filename)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False)
        print(f"已缓存 {filename}，共 {len(data)} 条")
    except Exception as e:
        print(f"缓存 {filename} 失败: {e}")

def load_cache(filename):
    """从本地缓存加载列表"""
    try:
        path = os.path.join(CACHE_DIR, filename)
        if os.path.exists(path):
            with open(path, 'r', encoding='utf-8') as f:
                data = json.load(f)
            print(f"从缓存加载 {filename}，共 {len(data)} 条")
            return data
    except Exception as e:
        print(f"加载缓存 {filename} 失败: {e}")
    return None

def ensure_auth():
    """确保已认证"""
    global _authenticated
    if not _authenticated:
        if not JQ_USERNAME or not JQ_PASSWORD:
            print("聚宽账号未配置，请设置 JQ_USERNAME 和 JQ_PASSWORD 环境变量")
            return False
        try:
            jq.auth(JQ_USERNAME, JQ_PASSWORD)
            _authenticated = True
            print("聚宽认证成功")
            return True
        except Exception as e:
            print(f"聚宽认证失败: {e}")
            return False
    return True

def convert_code_to_jq(code, asset_type='stock'):
    """将代码转换为聚宽格式"""
    if asset_type == 'stock':
        # 股票：6开头为上海，其他为深圳
        if code.startswith('6'):
            return f"{code}.XSHG"
        else:
            return f"{code}.XSHE"
    elif asset_type == 'futures':
        # 期货：直接使用传入的代码（需要带交易所后缀如 .CCFX）
        if '.' in code:
            return code
        # 如果没有后缀，默认使用中金所
        return f"{code}.CCFX"
    elif asset_type == 'options':
        # 期权：直接使用传入的代码（需要带交易所后缀）
        if '.' in code:
            return code
        # 如果没有后缀，默认上海期权交易所
        return f"{code}.XSHO"
    return code

@app.route('/api/stock/<code>')
def get_stock_data(code):
    """获取股票/期货/期权数据"""
    try:
        if not ensure_auth():
            return jsonify({'error': '聚宽账号认证失败'}), 500

        # 获取参数
        days = request.args.get('days', 60, type=int)
        offset = request.args.get('offset', 0, type=int)
        asset_type = request.args.get('type', 'stock')  # stock, futures, options

        # 转换代码
        jq_code = convert_code_to_jq(code, asset_type)

        # 计算结束日期
        today = pd.Timestamp.now().date()
        end_date = today - pd.Timedelta(days=offset)

        # 获取数据
        df = jq.get_price(jq_code, end_date=str(end_date), count=days,
                          fields=['open', 'close', 'high', 'low', 'volume'])

        if df is None or df.empty:
            return jsonify({'error': '未获取到数据'}), 404

        # 转换为前端需要的格式
        data = []
        for idx, row in df.iterrows():
            data.append({
                'day': idx.strftime('%Y-%m-%d'),
                'open': round(float(row['open']), 2),
                'close': round(float(row['close']), 2),
                'high': round(float(row['high']), 2),
                'low': round(float(row['low']), 2),
                'volume': int(row['volume'])
            })

        return jsonify(data)

    except Exception as e:
        print(f"获取数据错误: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/stock/name/<code>')
def get_stock_name(code):
    """获取股票/期货/期权名称"""
    try:
        if not ensure_auth():
            return jsonify({'error': '聚宽账号认证失败'}), 500

        asset_type = request.args.get('type', 'stock')
        jq_code = convert_code_to_jq(code, asset_type)
        info = jq.get_security_info(jq_code)
        return jsonify({'name': info.display_name if info else code})

    except Exception as e:
        return jsonify({'name': code})

@app.route('/api/stocks')
def get_all_stocks():
    """获取所有A股股票列表（优先聚宽，失败用缓存）"""
    try:
        if not ensure_auth():
            cached = load_cache('stocks.json')
            if cached:
                return jsonify(cached)
            return jsonify({'error': '聚宽账号认证失败且无缓存'}), 500

        stocks = jq.get_all_securities(types=['stock'])
        today = pd.Timestamp.now().date()

        stock_list = []
        for code, row in stocks.iterrows():
            end_date = row['end_date']
            if end_date is None or pd.isna(end_date):
                is_active = True
            else:
                is_active = pd.Timestamp(end_date).date() >= today

            if is_active:
                stock_list.append({
                    'code': code.split('.')[0],
                    'name': row['display_name'],
                    'start_date': str(row['start_date'])[:10] if row['start_date'] else ''
                })

        print(f"获取到 {len(stock_list)} 只A股股票")
        save_cache('stocks.json', stock_list)
        return jsonify(stock_list)

    except Exception as e:
        print(f"获取股票列表错误: {e}")
        cached = load_cache('stocks.json')
        if cached:
            return jsonify(cached)
        return jsonify({'error': str(e)}), 500

@app.route('/api/futures')
def get_all_futures():
    """获取期货合约列表（优先聚宽，失败用缓存）"""
    try:
        if not ensure_auth():
            cached = load_cache('futures.json')
            if cached:
                return jsonify(cached)
            return jsonify({'error': '聚宽账号认证失败且无缓存'}), 500

        # 获取所有期货合约
        futures = jq.get_all_securities(types=['futures'])

        if futures is None or futures.empty:
            cached = load_cache('futures.json')
            if cached:
                return jsonify(cached)
            return jsonify({'error': '获取期货列表为空，可能需要专业版权限'}), 403

        # 转换为列表格式
        futures_list = []
        today = pd.Timestamp.now().date()

        for code, row in futures.iterrows():
            end_date = row['end_date']

            # 过滤已到期合约
            if end_date is None or pd.isna(end_date):
                is_active = True
            else:
                is_active = pd.Timestamp(end_date).date() >= today

            if is_active:
                futures_list.append({
                    'code': code,  # 期货代码保留后缀，如 IF2503.CCFX
                    'name': row['display_name'],
                    'start_date': str(row['start_date'])[:10] if row['start_date'] else ''
                })

        print(f"获取到 {len(futures_list)} 个期货合约")
        save_cache('futures.json', futures_list)
        return jsonify(futures_list)

    except Exception as e:
        error_msg = str(e)
        print(f"获取期货列表错误: {error_msg}")
        cached = load_cache('futures.json')
        if cached:
            return jsonify(cached)
        # 判断是否是权限问题
        if 'permission' in error_msg.lower() or '权限' in error_msg or 'not allowed' in error_msg.lower():
            return jsonify({'error': '期货数据需要聚宽专业版权限'}), 403
        return jsonify({'error': f'获取期货列表失败: {error_msg}'}), 500

@app.route('/api/options')
def get_all_options():
    """获取期权合约列表（优先聚宽，失败用缓存）"""
    try:
        if not ensure_auth():
            cached = load_cache('options.json')
            if cached:
                return jsonify(cached)
            return jsonify({'error': '聚宽账号认证失败且无缓存'}), 500

        # 获取所有期权合约
        options = jq.get_all_securities(types=['options'])

        if options is None or options.empty:
            cached = load_cache('options.json')
            if cached:
                return jsonify(cached)
            return jsonify({'error': '获取期权列表为空，可能需要专业版权限'}), 403

        # 转换为列表格式
        options_list = []
        today = pd.Timestamp.now().date()

        for code, row in options.iterrows():
            end_date = row['end_date']

            # 过滤已到期合约
            if end_date is None or pd.isna(end_date):
                is_active = True
            else:
                is_active = pd.Timestamp(end_date).date() >= today

            if is_active:
                options_list.append({
                    'code': code,  # 期权代码保留后缀
                    'name': row['display_name'],
                    'start_date': str(row['start_date'])[:10] if row['start_date'] else ''
                })

        print(f"获取到 {len(options_list)} 个期权合约")
        save_cache('options.json', options_list)
        return jsonify(options_list)

    except Exception as e:
        error_msg = str(e)
        print(f"获取期权列表错误: {error_msg}")
        cached = load_cache('options.json')
        if cached:
            return jsonify(cached)
        # 判断是否是权限问题
        if 'permission' in error_msg.lower() or '权限' in error_msg or 'not allowed' in error_msg.lower():
            return jsonify({'error': '期权数据需要聚宽专业版权限'}), 403
        return jsonify({'error': f'获取期权列表失败: {error_msg}'}), 500

# ==================== 腾讯财经 API ====================

def convert_code_to_tencent(code):
    """将股票代码转换为腾讯格式（如 sh600519）"""
    code = code.split('.')[0]  # 去掉可能的后缀
    if code.startswith('6'):
        return f"sh{code}"
    else:
        return f"sz{code}"

def get_tencent_stock_name(code):
    """通过腾讯接口获取股票名称"""
    try:
        tencent_code = convert_code_to_tencent(code)
        url = f"https://qt.gtimg.cn/q={tencent_code}"
        resp = requests.get(url, timeout=5)
        resp.encoding = 'gbk'
        # 返回格式: v_sh600519="1~贵州茅台~600519~..."
        parts = resp.text.split('~')
        if len(parts) > 1:
            return parts[1]
        return code
    except:
        return code

@app.route('/api/tencent/stock/<code>')
def get_tencent_stock_data(code):
    """通过腾讯财经API获取股票K线数据"""
    try:
        days = request.args.get('days', 365, type=int)
        tencent_code = convert_code_to_tencent(code)

        url = "https://web.ifzq.gtimg.cn/appstock/app/fqkline/get"
        params = {
            'param': f'{tencent_code},day,,,{days},qfq'
        }

        resp = requests.get(url, params=params, timeout=10)
        resp.raise_for_status()
        result = resp.json()

        if result.get('code') != 0:
            return jsonify({'error': '腾讯API返回错误'}), 500

        stock_data = result.get('data', {}).get(tencent_code, {})
        kline = stock_data.get('qfqday') or stock_data.get('day', [])

        if not kline:
            return jsonify({'error': '未获取到数据'}), 404

        data = []
        for row in kline:
            if len(row) >= 6:
                data.append({
                    'day': row[0],
                    'open': round(float(row[1]), 2),
                    'close': round(float(row[2]), 2),
                    'high': round(float(row[3]), 2),
                    'low': round(float(row[4]), 2),
                    'volume': int(float(row[5]))
                })

        return jsonify(data)

    except Exception as e:
        print(f"腾讯API获取数据错误: {e}")
        return jsonify({'error': str(e)}), 500

@app.route('/api/tencent/stock/name/<code>')
def get_tencent_stock_name_api(code):
    """通过腾讯接口获取股票名称"""
    name = get_tencent_stock_name(code)
    return jsonify({'name': name})

@app.route('/api/tencent/stocks')
def get_tencent_stocks():
    """腾讯数据源不支持获取全部股票列表，返回空"""
    return jsonify([])

if __name__ == '__main__':
    app.run(port=5001, debug=True)