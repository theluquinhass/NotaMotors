import { Navigate, type RouteObject } from 'react-router';
import { GuestOnly, RequireAccess, RequireSession } from './auth/guards';
import { CheckoutPage } from './pages/checkout-page';
import { CompanyPage } from './pages/company-page';
import { DashboardPage } from './pages/dashboard-page';
import { LoginPage } from './pages/login-page';
import { NotFoundPage } from './pages/not-found-page';
import { PartiesListPage } from './pages/parties/parties-list-page';
import { PartyFormPage } from './pages/parties/party-form-page';
import { SaleDetailPage } from './pages/sales/sale-detail-page';
import { SaleNewPage } from './pages/sales/sale-new-page';
import { SalesListPage } from './pages/sales/sales-list-page';
import { SignupPage } from './pages/signup-page';
import { AcceptInvitePage } from './pages/team/accept-invite-page';
import { TeamPage } from './pages/team/team-page';
import { ExpensesPage } from './pages/expenses/expenses-page';
import { StockDetailPage } from './pages/stock/stock-detail-page';
import { StockListPage } from './pages/stock/stock-list-page';
import { StockPurchasePage } from './pages/stock/stock-purchase-page';
import { VehicleFormPage } from './pages/vehicles/vehicle-form-page';
import { VehiclesListPage } from './pages/vehicles/vehicles-list-page';

export const routes: RouteObject[] = [
  // Até existir a landing page (marco 2), a raiz leva ao login.
  { path: '/', element: <Navigate to="/login" replace /> },
  {
    path: '/cadastro',
    element: (
      <GuestOnly>
        <SignupPage />
      </GuestOnly>
    ),
  },
  {
    path: '/login',
    element: (
      <GuestOnly>
        <LoginPage />
      </GuestOnly>
    ),
  },
  { path: '/app', element: <RequireAccess>{(me) => <DashboardPage me={me} />}</RequireAccess> },
  {
    path: '/app/empresa',
    element: <RequireAccess>{(me) => <CompanyPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/pessoas',
    element: <RequireAccess>{(me) => <PartiesListPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/pessoas/nova',
    element: <RequireAccess>{(me) => <PartyFormPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/pessoas/:id',
    element: <RequireAccess>{(me) => <PartyFormPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/estoque',
    element: <RequireAccess>{(me) => <StockListPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/estoque/entrada',
    element: <RequireAccess>{(me) => <StockPurchasePage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/estoque/:id',
    element: <RequireAccess>{(me) => <StockDetailPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/vendas',
    element: <RequireAccess>{(me) => <SalesListPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/vendas/nova',
    element: <RequireAccess>{(me) => <SaleNewPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/vendas/:id',
    element: <RequireAccess>{(me) => <SaleDetailPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/veiculos',
    element: <RequireAccess>{(me) => <VehiclesListPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/veiculos/novo',
    element: <RequireAccess>{(me) => <VehicleFormPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/veiculos/:id',
    element: <RequireAccess>{(me) => <VehicleFormPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/despesas',
    element: <RequireAccess>{(me) => <ExpensesPage me={me} />}</RequireAccess>,
  },
  {
    path: '/app/equipe',
    element: <RequireAccess>{(me) => <TeamPage me={me} />}</RequireAccess>,
  },
  // Link do convite: aberto, quem recebe ainda não tem conta.
  { path: '/convite/:token', element: <AcceptInvitePage /> },
  {
    path: '/checkout',
    element: <RequireSession>{(me) => <CheckoutPage me={me} />}</RequireSession>,
  },
  { path: '*', element: <NotFoundPage /> },
];
