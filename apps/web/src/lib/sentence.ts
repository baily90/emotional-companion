// 流式切句器:线性扫描 + 短句合并 + 长句按逗号兜底
//
// 设计目标:
// - 每个字符在一次回复里最多被扫一遍(O(n)),不再每个 delta 全量扫描;
// - 不足最短长度的碎片与下一句合并,避免「嗯。」这类高频短 TTS 调用;
// - 首句放宽最短长度,让第一段音频更早出来;
// - 长句超过 max 还没有句末标点时,退而按最后一个逗号/顿号切;
// - 顺手剥掉 Markdown 记号,避免 TTS 把 * # 之类念出来。

const FINAL = new Set('。！？!?；;\n');
const CLAUSE = new Set('，,、：:');
const MARKDOWN = /[*#_>`~]/g;
const MEANINGFUL = /[一-鿿A-Za-z0-9]/;

// 去掉 Markdown 记号;纯标点/空白返回空串(不送 TTS)
const clean = (s: string) => {
  const t = s.replace(MARKDOWN, '').trim();
  return MEANINGFUL.test(t) ? t : '';
};

export interface SplitterOptions {
  /** 非首句最短长度(含标点) */
  min: number;
  /** 单句最长长度,超过则按逗号兜底切 */
  max: number;
  /** 首句最短长度(更短 → 首包音频更早) */
  firstMin: number;
}

export interface Splitter {
  /** 追加流式文本,返回本次可以送去 TTS 的完整句子 */
  push(delta: string): string[];
  /** 流结束时输出剩余文本(即使不足最短长度) */
  flush(): string[];
}

export function createSplitter(opts: Partial<SplitterOptions> = {}): Splitter {
  const { min = 6, max = 40, firstMin = 4 } = opts;

  let buf = '';
  let scan = 0; // 已扫描位置:只扫新增部分
  let emitted = 0; // 已输出句数(首句放宽 min)

  function emitComplete(lastEnd: number): string[] {
    const out: string[] = [];

    // 只切出「最后一个终结符及之前」的部分,尾部残句留在缓冲区
    const complete = buf.slice(0, lastEnd + 1);
    buf = buf.slice(lastEnd + 1);

    let carry = '';
    for (const raw of complete.split(/(?<=[。！？!?；;\n])/)) {
      const t = clean(raw);
      if (!t) continue;
      const merged = carry + t;
      const need = emitted === 0 ? firstMin : min;
      if (merged.length < need) {
        carry = merged;
        continue;
      }
      out.push(merged);
      emitted++;
      carry = '';
    }

    // 太短的残句继续留在缓冲区,和后续文本合并
    buf = carry + buf;
    scan = 0;
    return out;
  }

  return {
    push(delta: string): string[] {
      if (!delta) return [];
      buf += delta;

      // 从上次扫描位置往后找最后一个句子终结符
      let last = -1;
      for (let i = scan; i < buf.length; i++) {
        if (FINAL.has(buf[i])) last = i;
      }
      if (last >= 0) return emitComplete(last);

      scan = buf.length;

      // 长句兜底:超过 max 仍无句末标点,按最后一个逗号切
      if (buf.length >= max) {
        for (let i = buf.length - 1; i >= 0; i--) {
          if (!CLAUSE.has(buf[i])) continue;
          if (i + 1 >= min) {
            const head = clean(buf.slice(0, i + 1));
            buf = buf.slice(i + 1);
            scan = 0;
            if (head) {
              emitted++;
              return [head];
            }
          }
          break;
        }
      }

      return [];
    },

    flush(): string[] {
      const rest = clean(buf);
      buf = '';
      scan = 0;
      return rest ? [rest] : [];
    },
  };
}
