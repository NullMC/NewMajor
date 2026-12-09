import { lazy, Suspense } from 'react'
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom'
import { PublicLayout, ScrollToTop } from '@/components/layout/PublicLayout'
import { PageLoader } from '@/components/ui/Spinner'
import { RequireAdmin, RequireAuth, RequireCustomer } from '@/features/auth/guards'
import { SetupNotice } from './SetupNotice'
import { isSupabaseConfigured } from '@/lib/supabase'
import { retryImport } from '@/lib/chunks'
import { RouteError } from './RouteError'

// Ogni pagina è un file a parte: se il browser non riesce a scaricarlo (rilascio nuovo,
// server riavviato, rete caduta) la pagina si ricarica da sola una volta, poi RouteError.
const page: typeof lazy = (factory) => lazy(retryImport(factory))

// Pagine pubbliche (code splitting per route)
const HomePage = page(() => import('@/features/content/HomePage'))
const CatalogPage = page(() => import('@/features/catalog/CatalogPage'))
const ProductPage = page(() => import('@/features/catalog/ProductPage'))
const ConfiguratorPage = page(() => import('@/features/configurator/ConfiguratorPage'))
const CartPage = page(() => import('@/features/cart/CartPage'))
const CheckoutPage = page(() => import('@/features/checkout/CheckoutPage'))
const OrderConfirmationPage = page(() => import('@/features/checkout/OrderConfirmationPage'))
const AboutPage = page(() => import('@/features/content/AboutPage'))
const FaqPage = page(() => import('@/features/content/FaqPage'))
const ContactPage = page(() => import('@/features/content/ContactPage'))
const CreditsPage = page(() => import('@/features/content/CreditsPage'))
const CmsPage = page(() => import('@/features/content/CmsPage'))
const NotFoundPage = page(() => import('@/features/content/NotFoundPage'))
const LoginPage = page(() => import('@/features/auth/LoginPage'))
const RegisterPage = page(() => import('@/features/auth/RegisterPage'))
const ForgotPasswordPage = page(() => import('@/features/auth/ForgotPasswordPage'))
const ResetPasswordPage = page(() => import('@/features/auth/ResetPasswordPage'))

// Area cliente
const AccountLayout = page(() => import('@/features/account/AccountLayout'))
const AccountOverview = page(() => import('@/features/account/OverviewPage'))
const AccountOrders = page(() => import('@/features/account/OrdersPage'))
const AccountOrderDetail = page(() => import('@/features/account/OrderDetailPage'))
const AccountNotifications = page(() => import('@/features/account/NotificationsPage'))
const AccountProfile = page(() => import('@/features/account/ProfilePage'))
const AccountAddresses = page(() => import('@/features/account/AddressesPage'))

// Backoffice
const AdminLayout = page(() => import('@/features/admin/AdminLayout'))
const AdminLogin = page(() => import('@/features/admin/AdminLoginPage'))
const AdminDashboard = page(() => import('@/features/admin/DashboardPage'))
const AdminOrders = page(() => import('@/features/admin/orders/OrdersPage'))
const AdminOrderDetail = page(() => import('@/features/admin/orders/OrderDetailPage'))
const AdminManualOrder = page(() => import('@/features/admin/orders/ManualOrderPage'))
const AdminProducts = page(() => import('@/features/admin/catalog/ProductsPage'))
const AdminProductEdit = page(() => import('@/features/admin/catalog/ProductEditPage'))
const AdminCategories = page(() => import('@/features/admin/catalog/CategoriesPage'))
const AdminGarmentTypes = page(() => import('@/features/admin/catalog/GarmentTypesPage'))
const AdminAssets = page(() => import('@/features/admin/catalog/AssetsPage'))
const AdminContent = page(() => import('@/features/admin/content/HomeContentPage'))
const AdminPages = page(() => import('@/features/admin/content/PagesPage'))
const AdminPageEdit = page(() => import('@/features/admin/content/PageEditPage'))
const AdminFaqs = page(() => import('@/features/admin/content/FaqsPage'))
const AdminPortfolio = page(() => import('@/features/admin/content/PortfolioPage'))
const AdminMedia = page(() => import('@/features/admin/content/MediaPage'))
const AdminNotFound = page(() => import('@/features/admin/AdminNotFoundPage'))
const AdminUsers = page(() => import('@/features/admin/users/UsersPage'))
const AdminUserDetail = page(() => import('@/features/admin/users/UserDetailPage'))
const AdminNotifications = page(() => import('@/features/admin/comms/NotificationsPage'))
const AdminReminders = page(() => import('@/features/admin/comms/RemindersPage'))
const AdminContacts = page(() => import('@/features/admin/comms/ContactRequestsPage'))
const AdminStatuses = page(() => import('@/features/admin/settings/StatusesPage'))
const AdminSettings = page(() => import('@/features/admin/settings/SettingsPage'))
const AdminAudit = page(() => import('@/features/admin/settings/AuditLogPage'))
const AdminAccount = page(() => import('@/features/admin/AccountPage'))

function Root() {
  return (
    <>
      <ScrollToTop />
      <Suspense fallback={<PageLoader />}>
        <Outlet />
      </Suspense>
    </>
  )
}

const router = createBrowserRouter([
  {
    element: <Root />,
    errorElement: <RouteError standalone />,
    children: [
      {
        element: <PublicLayout />,
        children: [
          {
            // errori di una pagina pubblica: intestazione e piè di pagina restano
            errorElement: <RouteError />,
            children: [
              { index: true, element: <HomePage /> },
              { path: 'catalogo', element: <CatalogPage /> },
              { path: 'catalogo/:categorySlug', element: <CatalogPage /> },
              { path: 'prodotti/:slug', element: <ProductPage /> },
              { path: 'prodotti/:slug/personalizza', element: <ConfiguratorPage /> },
              { path: 'carrello', element: <CartPage /> },
              { path: 'checkout', element: <RequireAuth><CheckoutPage /></RequireAuth> },
              { path: 'ordine-confermato/:id', element: <RequireAuth><OrderConfirmationPage /></RequireAuth> },
              { path: 'chi-siamo', element: <AboutPage /> },
              { path: 'faq', element: <FaqPage /> },
              { path: 'contatti', element: <ContactPage /> },
              { path: 'crediti', element: <CreditsPage /> },
              { path: 'accedi', element: <LoginPage /> },
              { path: 'registrati', element: <RegisterPage /> },
              { path: 'password-dimenticata', element: <ForgotPasswordPage /> },
              { path: 'reimposta-password', element: <ResetPasswordPage /> },
              {
                path: 'account',
                element: <RequireCustomer><AccountLayout /></RequireCustomer>,
                children: [
                  { index: true, element: <AccountOverview /> },
                  { path: 'ordini', element: <AccountOrders /> },
                  { path: 'ordini/:id', element: <AccountOrderDetail /> },
                  { path: 'notifiche', element: <AccountNotifications /> },
                  { path: 'profilo', element: <AccountProfile /> },
                  { path: 'indirizzi', element: <AccountAddresses /> },
                ],
              },
              { path: ':slug', element: <CmsPage /> },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
      { path: 'admin/accedi', element: <AdminLogin /> },
      {
        path: 'admin',
        element: <RequireAdmin><AdminLayout /></RequireAdmin>,
        children: [
          {
            errorElement: <RouteError home="/admin" />,
            children: [
              { index: true, element: <AdminDashboard /> },
              { path: 'ordini', element: <AdminOrders /> },
              { path: 'ordini/nuovo', element: <AdminManualOrder /> },
              { path: 'ordini/:id', element: <AdminOrderDetail /> },
              { path: 'prodotti', element: <AdminProducts /> },
              { path: 'prodotti/:id', element: <AdminProductEdit /> },
              { path: 'categorie', element: <AdminCategories /> },
              { path: 'tipologie', element: <AdminGarmentTypes /> },
              { path: 'libreria', element: <AdminAssets /> },
              { path: 'contenuti', element: <AdminContent /> },
              { path: 'pagine', element: <AdminPages /> },
              { path: 'pagine/:id', element: <AdminPageEdit /> },
              { path: 'faq', element: <AdminFaqs /> },
              { path: 'portfolio', element: <AdminPortfolio /> },
              { path: 'media', element: <AdminMedia /> },
              { path: 'utenti', element: <AdminUsers /> },
              { path: 'utenti/:id', element: <AdminUserDetail /> },
              { path: 'notifiche', element: <AdminNotifications /> },
              { path: 'promemoria', element: <AdminReminders /> },
              { path: 'richieste', element: <AdminContacts /> },
              { path: 'stati', element: <AdminStatuses /> },
              { path: 'impostazioni', element: <AdminSettings /> },
              { path: 'registro', element: <AdminAudit /> },
              { path: 'account', element: <AdminAccount /> },
              { path: '*', element: <AdminNotFound /> },
            ],
          },
        ],
      },
    ],
  },
])

export function App() {
  if (!isSupabaseConfigured) return <SetupNotice />
  return <RouterProvider router={router} />
}
