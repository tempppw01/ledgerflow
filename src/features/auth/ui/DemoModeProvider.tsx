import { useCallback, useMemo, useState, useRef, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { clearLedgerMemory } from '../../../shared/store/clearLedgerMemory';
import { useFinanceStore } from '../../../shared/store/useFinanceStore';
import { useTFallback } from '../../../shared/lib/useTFallback';
import { DemoModeContext, prefersLogin, rememberLoginPreference } from './demoMode';

/**
 * 演示模式的常驻角标。
 *
 * 它承担四件事,缺一件用户就会误判自己在用真实账本:
 *   1. 说清现在是什么模式(未登录 = 演示);
 *   2. 说清数据的去向(**不写入数据库**,刷新或登录后清空);
 *   3. 给一条明确的路回到真账号(登录);
 *   4. 账本还是空的时候,给一条「载入示例账本」—— 空账本下所有图表都是 ¥0.00/「暂无数据」,
 *      那什么也没演示出来。这是**可选**的一步:不点就仍是干净的空账本。
 *
 * 工作区挂载后放在正文开头,避免遮住记账、输入与列表操作。
 *
 * 它有「我知道了」可以收起来(2026-12-01 按用户要求加的)。原先刻意不做关闭按钮 ——
 * 模式提示被关掉,用户就可能忘了自己在一个不保存数据的界面上。所以「收起」只记在组件状态里,
 * 不落任何持久存储:刷新页面(演示账本也随之清空)时会重新提醒一次。
 */
export function DemoModeNotice({ onExit }: { onExit: () => void }) {
  const tf = useTFallback();
  const mounted = useRef(false);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  /*
   * 只看「账本里有没有东西」,不看余额:默认骨架的两个账户余额是 0,那是空账本的正常样子。
   * 载入示例之后这个值变真,按钮自己就消失了(不需要额外记状态)。
   */
  const hasLedgerData = useFinanceStore(
    (state) => state.transactions.length > 0 || state.subscriptions.length > 0
  );

  /*
   * 示例账本按需加载:十几 kB 的数据只在用户真的点这一下时才用,
   * 没理由让它进首屏(实测它在入口 chunk 里)。
   */
  const loadSampleLedger = () => {
    if (loading) return;
    setLoading(true);
    setSampleLoadFailed(false);
    void import('../model/demoSampleLedger')
      .then(({ applyDemoSampleLedger }) => {
        if (!mounted.current) return;
        const state = useFinanceStore.getState();
        if (!state.transactions.length && !state.subscriptions.length) applyDemoSampleLedger();
        setActionsOpen(false);
      })
      .catch(() => setSampleLoadFailed(true))
      .finally(() => setLoading(false));
  };

  /*
   * 窄屏(≤640px)默认只露一行说明,两个动作收在「▾」后面 —— 不是为了好看:
   * 这两个按钮在窄屏是整行宽的,摊开时实测盖住页面上 6/10 个数字键
   * (点「7」命中的是「载入示例账本」)。桌面端两个按钮并排、只占 26px 高,不需要折叠。
   */
  const [actionsOpen, setActionsOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  /* 按需 chunk 加载失败时说一句,而不是点了没反应。 */
  const [sampleLoadFailed, setSampleLoadFailed] = useState(false);
  /* 「我知道了」把角标收起来:只记组件状态,刷新即恢复(理由见组件头部注释)。 */
  const [dismissed, setDismissed] = useState(false);

  /*
   * 收起后整块不渲染。出口不会因此丢:顶栏账号菜单里还有一条「登录以使用你的账本」。
   */
  if (dismissed) return null;

  return (
    <div
      className={`sql-sync-notice is-warning demo-mode-notice${actionsOpen ? ' is-actions-open' : ''}`}
      role="status"
      aria-live="polite"
    >
      <span className="sql-sync-notice-dot" aria-hidden="true" />
      <span>{tf('demo.badge', '演示模式:数据不会写入数据库,刷新或登录后会清空。')}</span>
      <button
        type="button"
        className="demo-mode-notice-toggle"
        aria-expanded={actionsOpen}
        aria-controls="demo-mode-notice-actions"
        aria-label={
          actionsOpen
            ? tf('demo.collapseActions', '收起演示模式操作')
            : tf('demo.expandActions', '展开演示模式操作')
        }
        title={
          actionsOpen
            ? tf('demo.collapseActions', '收起演示模式操作')
            : tf('demo.expandActions', '展开演示模式操作')
        }
        onClick={() => setActionsOpen((current) => !current)}
      >
        {actionsOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
      </button>
      {/*
       * 三个动作包一层:角标宽 420px,说明文字 + 三颗按钮一行放不下 ——
       * 包起来之后让它们在窄处**整体换到第二行**,而不是把说明文字挤成一列。
       * 窄屏那套「折叠在 ▾ 后面」的规则也改到这层上(见 global.css)。
       */}
      <div id="demo-mode-notice-actions" className="demo-mode-notice-actions">
        {!hasLedgerData ? (
          <button type="button" onClick={loadSampleLedger} disabled={loading} aria-busy={loading}>
            {tf('demo.loadSample', '载入示例账本')}
          </button>
        ) : null}
        <button type="button" onClick={onExit}>
          {tf('demo.signIn', '登录以使用你的账本')}
        </button>
        <button type="button" onClick={() => setDismissed(true)}>
          {tf('demo.dismiss', '我知道了')}
        </button>
      </div>
      {/* 外层角标本身就是 role="status",这里不再套一层(嵌套 live region 会重复播报)。 */}
      {sampleLoadFailed ? (
        <span>{tf('demo.sampleFailed', '示例账本加载失败,请检查网络后重试。')}</span>
      ) : null}
    </div>
  );
}

/**
 * 演示模式的状态层。放在路由最外层:未登录时的演示模式要能绕过数据库那一整层,
 * 所以「是不是演示态」必须比 DatabaseInitializationGate 更早存在。
 */
export function DemoModeProvider({ children }: { children: ReactNode }) {
  const [isDemo, setIsDemo] = useState(false);
  const [noticeHost, setNoticeHost] = useState<HTMLDivElement | null>(null);

  const enterDemo = useCallback(() => {
    /*
     * 进演示前先清空账本内存。必做:退出登录不会清账本(那些 store 只活在内存里),
     * 于是「A 退出登录 → B 点演示模式」会看到 A 的账户与流水。演示账本一律从空开始。
     */
    clearLedgerMemory();
    setIsDemo(true);
  }, []);

  const autoEnterDemo = useCallback(() => {
    if (prefersLogin()) return;
    enterDemo();
  }, [enterDemo]);

  const exitDemo = useCallback(() => {
    rememberLoginPreference();
    // 演示期间录入的东西留在演示里:它从没进过数据库,也不该混进随后登录的真实账本。
    clearLedgerMemory();
    setIsDemo(false);
  }, []);

  const value = useMemo(
    () => ({ isDemo, enterDemo, autoEnterDemo, exitDemo, setNoticeHost }),
    [autoEnterDemo, enterDemo, exitDemo, isDemo, setNoticeHost]
  );

  const notice = isDemo ? <DemoModeNotice onExit={exitDemo} /> : null;
  return (
    <DemoModeContext.Provider value={value}>
      {children}
      {noticeHost ? createPortal(notice, noticeHost) : notice}
    </DemoModeContext.Provider>
  );
}
