import cn from 'flag-icons/flags/4x3/cn.svg';
import hk from 'flag-icons/flags/4x3/hk.svg';
import jp from 'flag-icons/flags/4x3/jp.svg';
import kr from 'flag-icons/flags/4x3/kr.svg';
import gb from 'flag-icons/flags/4x3/gb.svg';
import de from 'flag-icons/flags/4x3/de.svg';
import us from 'flag-icons/flags/4x3/us.svg';
const flags: Record<string, string> = { cn, hk, jp, kr, gb, de, us };
export function MarketFlag({ flag }: { flag: string }) {
  const code = Array.from(flag.toLowerCase(), (c) => {
    const n = c.codePointAt(0)!;
    return n >= 0x1f1e6 && n <= 0x1f1ff ? String.fromCharCode(n - 0x1f1e6 + 97) : c;
  }).join('');
  return flags[code] ? (
    <img className="market-flag" src={flags[code]} alt="" width="16" height="12" />
  ) : null;
}
