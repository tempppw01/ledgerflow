import { Navigate, createBrowserRouter } from 'react-router-dom';
import { DatabaseInitializationGate } from '../../features/database-provider/ui/DatabaseInitializationGate';
import { DemoModeProvider } from '../../features/auth/ui/DemoModeProvider';
import { AppLayout } from '../../widgets/layout/AppLayout';
import { NotFoundPage, RouteErrorPage } from './RouteErrorPage';
import { DatabaseSettingsRoute } from './DatabaseSettingsRoute';
import {
  AboutPage,
  AssistantPage,
  BalanceChangesPage,
  DocsPage,
  CategoriesAccountsPage,
  ExchangePage,
  FinancePage,
  FinancialAnalysisPage,
  GlobalMemoryPage,
  HelpPage,
  InvestmentsPage,
  RecycleBinPage,
  RepaymentManagementPage,
  SalaryToolsPage,
  SettingsPage,
  SmartBudgetPage,
  SubscriptionsPage,
  TransactionEditPage,
  TransactionsPage
} from './lazyPages';
import { HomeRoute } from './HomeRoute';

export const router = createBrowserRouter([
  {
    path: '/docs',
    element: <DocsPage />,
    errorElement: <RouteErrorPage />
  },
  { path: '/docs/:topic', element: <DocsPage />, errorElement: <RouteErrorPage /> },
  {
    path: '/',
    errorElement: <RouteErrorPage />,
    element: (
      /*
       * DemoModeProvider 放在最外层:未登录时的演示模式要能**绕过数据库那一整层**,
       * 所以「是不是演示态」这件事必须比 DatabaseInitializationGate 更早存在,
       * 后者才能在演示态直接放行(见它的 isDemo 分支)。
       */
      <DemoModeProvider>
        <DatabaseInitializationGate>
          <AppLayout />
        </DatabaseInitializationGate>
      </DemoModeProvider>
    ),
    children: [
      { index: true, element: <HomeRoute /> },
      { path: 'transactions', element: <TransactionsPage /> },
      { path: 'transactions/new', element: <TransactionEditPage /> },
      { path: 'transactions/:id', element: <TransactionEditPage /> },
      { path: 'categories-accounts', element: <CategoriesAccountsPage /> },
      { path: 'balance-changes', element: <BalanceChangesPage /> },
      { path: 'recycle-bin', element: <RecycleBinPage /> },
      { path: 'subscriptions', element: <SubscriptionsPage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: 'about', element: <AboutPage /> },
      { path: 'assistant', element: <AssistantPage /> },
      { path: 'database-settings', element: <DatabaseSettingsRoute /> },
      { path: 'exchange', element: <ExchangePage /> },
      { path: 'finance', element: <FinancePage /> },
      { path: 'investments', element: <InvestmentsPage /> },
      { path: 'investments/flow', element: <Navigate to="/investments" replace /> },
      { path: 'financial-analysis', element: <FinancialAnalysisPage /> },
      { path: 'salary-tools', element: <SalaryToolsPage /> },
      { path: 'repayment-management', element: <RepaymentManagementPage /> },
      { path: 'smart-budget', element: <SmartBudgetPage /> },
      { path: 'global-memory', element: <GlobalMemoryPage /> },
      { path: 'help', element: <HelpPage /> },
      { path: 'tags', element: <Navigate to="/categories-accounts" replace /> },
      { path: '*', element: <NotFoundPage /> }
    ]
  }
]);
