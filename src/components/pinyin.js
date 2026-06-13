// 拼音首字母工具 - 基于 pinyin-pro 库
import { pinyin } from 'pinyin-pro';

// 缓存已计算的拼音首字母，避免重复计算
const cache = new Map();

// 获取字符串的拼音首字母缩写（小写）
export const getPinyinInitials = (str) => {
  if (cache.has(str)) return cache.get(str);
  try {
    const result = pinyin(str, { pattern: 'first', type: 'array' })
      .join('')
      .toLowerCase();
    cache.set(str, result);
    return result;
  } catch {
    return '';
  }
};
