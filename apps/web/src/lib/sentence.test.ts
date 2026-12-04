import { describe, expect, it } from 'vitest';
import { createSplitter } from './sentence';

describe('createSplitter', () => {
  it('按句末标点切分', () => {
    const s = createSplitter();
    expect(s.push('你好呀。')).toEqual(['你好呀。']);
    expect(s.push('今天天气不错！')).toEqual(['今天天气不错！']);
    expect(s.flush()).toEqual([]);
  });

  it('首句可短,后续短句会合并', () => {
    const s = createSplitter();
    expect(s.push('你好。')).toEqual([]); // 2 字 < firstMin(4)
    expect(s.push('我是小暖。')).toEqual(['你好。我是小暖。']);
    expect(s.push('我很好。')).toEqual([]); // 4 字 < min(6)
    expect(s.push('谢谢你。')).toEqual(['我很好。谢谢你。']);
  });

  it('剥离 Markdown 记号', () => {
    const s = createSplitter();
    expect(s.push('**你好呀**。')).toEqual(['你好呀。']);
  });

  it('长句没有句末标点时按逗号兜底', () => {
    const s = createSplitter({ min: 6, max: 10, firstMin: 4 });
    expect(s.push('一二三四五六，')).toEqual([]);
    expect(s.push('七八九十，')).toEqual(['一二三四五六，七八九十，']);
  });

  it('flush 输出不足最短长度的残句', () => {
    const s = createSplitter();
    expect(s.push('嗯。')).toEqual([]);
    expect(s.flush()).toEqual(['嗯。']);
  });

  it('逐字流式输入不丢字、不乱序', () => {
    const s = createSplitter();
    const input = '你好呀。今天过得怎么样？我最近有点累，但是还好。';
    const out: string[] = [];
    for (const ch of input) out.push(...s.push(ch));
    out.push(...s.flush());
    expect(out.join('')).toBe(input);
  });

  it('纯标点/空白不产生句子', () => {
    const s = createSplitter();
    expect(s.push('，。！')).toEqual([]);
    expect(s.flush()).toEqual([]);
  });
});
