import React, {useEffect, useMemo, useRef, useState} from 'react';
import PreorderDialog from './PreorderDialog.jsx';
import {armTaskSounds, notifyTaskCompletion} from './taskSounds.js';
import {createTaskCompletionObserver} from './taskCompletion.js';
import {beginJsonImportRecord, finishJsonImportRecord, readJsonImportHistory, saveJsonImportHistory} from './jsonImportHistory.js';
import {createRoot} from 'react-dom/client';
import {collectHistory, collectLatest} from './market/observations.js';
import {
  AlertCircle,
  ArrowUpRight,
  BellRing,
  BarChart3,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clipboard,
  Clock3,
  Database,
  Eye,
  EyeOff,
  Filter,
  Link2,
  LoaderCircle,
  Package,
  PanelRight,
  Plus,
  RefreshCw,
  Save,
  Search,
  SlidersHorizontal,
  Tag,
  TimerReset,
  TriangleAlert,
  Wrench,
  ShieldCheck,
  ShoppingBag,
  Store,
  Trash2,
  X,
  Zap,
} from './AtlasGlyphs.jsx';
import './atlas.css';
import './style.css';
import {WorkspaceLoad, lazyWorkspace} from './WorkspaceLoad.jsx';
import {motionAllowed} from './appearance.js';
import {useAppearance, useBootAppearance} from './useAppearance.js';
import {useWorkspaceMotion} from './useWorkspaceMotion.js';
import ThemeStudio from './ThemeStudio.jsx';
import WorkspaceHeading from './WorkspaceHeading.jsx';
import TidemarkKeel from './TidemarkKeel.jsx';
import MonitorReadings from './AtlasSignalLens.jsx';
import {monitorSnapshot} from './workspaceSignal.js';
import {readAccountPage} from './accountLists.js';
import {AtlasSegments, AtlasPagination} from './AtlasCatalogControls.jsx';
import './monitorStudio.css';
import MonitorSources from './MonitorSources.jsx';
import PurchaseItems from './PurchaseItems.jsx';
import PurchaseFields, {CHECKOUT_STORAGE, PurchaseTarget} from './PurchaseFields.jsx';
import CheckoutReview from './CheckoutReview.jsx';
import {channelOptions, checkoutDraft, checkoutProblem, purchaseLines, readCheckout} from './checkoutModel.js';
import {AtlasCheckbox, AtlasSelect} from './AtlasChoice.jsx';
import {AtlasCharge, AtlasMore, AtlasSwitch} from './AtlasActions.jsx';
import {AtlasConfirm, AtlasLead, AtlasSuggest} from './AtlasDetails.jsx';
import {AtlasBlank} from './AtlasBlank.jsx';
import {QuickOverviewDrawer} from './QuickOverviewDrawer.jsx';
import ProductImage from './ProductImage.jsx';
import ProductDetailDrawer from './ProductDetailDrawer.jsx';
import ProductOverviewView from './ProductOverviewView.jsx';
import {
  compactTime, intervalLabel, itemCategory, itemIsUnlisted, itemPrice, itemPurchasable,
  itemShopName, itemStock, itemStockLabel, money, UNLISTED_ERROR_MARKERS,
} from './productCatalog.js';
import {buildSub2ApiAutomationSaveNotice, buildSub2ApiImportNotice, sub2ApiHistoryDeleteErrorMessage} from './sub2apiNotices.js';
import {DEFAULT_SUB2API_SECTION, SUB2API_SECTIONS, normalizeSub2ApiSection} from './sub2apiNavigation.js';
import {readSub2ApiCardAssignment, SUB2API_CARD_ASSIGNMENT_KEY} from './sub2apiAssignment.js';
import {
  EMPTY_SHOP_WAF_STATE,
  normalizeShopWafState,
  shopWafSessionActive,
  shopWafShouldComplete,
  shopWafShouldPoll,
  shopWafProxyLabel,
  shopWafResponseMatches,
} from './shopWafModel.js';
import {
  CARD_RECLAIM_POLL_TIMEOUT_MS,
  CARD_RECLAIM_POLL_TIMEOUT_SECONDS,
  pollForReclaimDownloads,
  reclaimPollingFailureMessage,
} from './sub2apiCardPolling.js';
import {
  normalizeSub2ApiRecoveryResult,
  recoveryResultForProgress,
} from './sub2apiRecoveryModel.js';
import {InstallWizard, LoginView} from './AuthGate.jsx';
import VersionMenu from './VersionMenu.jsx';
import WatchRail from './WatchRail.jsx';
import './workspaceTypeLayout.css';
import './blankPlacements.css';
import {AtlasProvider, PanelKicker, SignalDot, Contours, ScanLine, IdxBadge, EchoDot, AtlasIcon, AtlasStrip} from './atlas.js';
import {
  DEFAULT_SHOP_BATCH_SYNC_INTERVAL_SECONDS,
  normalizeShopBatchSyncInterval,
  shopBatchSyncIntervalLabel,
  summarizeShopBatchSync,
} from './shopBatchSyncModel.js';
import {
  AUTH_MODES,
  canManageWorkspace,
  canAccessView,
  defaultViewFor,
  isAdmin,
  normalizeInstallStatus,
  normalizeMode,
  normalizeSession,
  requiresLogin,
  roleLabel,
} from './authModel.js';
import {
  clampProductPage,
  DEFAULT_PRODUCT_PAGE_SIZE,
  paginateProducts,
  PRODUCT_PAGE_SIZE_OPTIONS,
  productPageCount,
} from './productPagination.js';

const API = '/api';
const CHECKOUT_PROFILE_KEY = 'ldxp-checkout-profile-v1';
const AUTH_TOKEN_KEY = 'ldxp-auth-token-v1';
let apiAuthToken = '';
const taskCompletions = createTaskCompletionObserver(notifyTaskCompletion);

function setApiAuthToken(value) {
  const next = String(value || '').trim();
  if (next !== apiAuthToken) taskCompletions.reset();
  apiAuthToken = next;
}

// A navigation hint only imports code. Existing permission checks still gate rendering and API calls.
const {View: OrderQueryView, preload: orders} = lazyWorkspace('orders', '订单查询', () => import('./OrderQueryView.jsx'));
const {View: ReclaimView, preload: reclaim} = lazyWorkspace('reclaim', '401 找回 · 一键复活', () => import('./ReclaimView.jsx'));
const {View: Sub2ApiView, preload: sub2api} = lazyWorkspace('sub2api', 'Sub2API', () => import('./Sub2ApiView.jsx'));
const {View: PriceJournal, preload: preloadHistory} = lazyWorkspace('history', '价格记录', () => import('./PriceJournal.jsx'));
const {View: ShopPrices, preload: shopPrices} = lazyWorkspace('shopPrices', '店铺行情', () => import('./market/ShopPrices.jsx'));
const {View: SettingsView, preload: settings} = lazyWorkspace('settings', '系统设置', () => import('./SettingsView.jsx'));
const FEATURE_MODULE_LOADERS = {orders, reclaim, sub2api, history:preloadHistory, shopPrices, settings};
const DEFAULT_SUB2API_AUTOMATION = {
  enabled: false,
  interval_seconds: 300,
  auto_import: false,
  max_reclaim_attempts: 3,
  revive_on_401: true,
  revive_concurrency: 2,
};
const EMPTY_CARD_IMPORT_HISTORY = {
  items: [],
  total: 0,
  page: 1,
  page_size: 10,
  pages: 1,
  status: 'all',
  summary: {total: 0, success: 0, failed: 0, pending: 0, successful_accounts: 0, failed_accounts: 0},
};
const MONITOR_INTERVAL_OPTIONS = [60, 300, 900, 1800, 3600];
const STOREFRONT_HOSTS = new Set(['pay.ldxp.cn', 'wzyp.cn']);

function parseStorefrontUrl(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    return null;
  }
  const hostname = parsed.hostname.toLowerCase();
  if (parsed.protocol !== 'https:' || !STOREFRONT_HOSTS.has(hostname)
    || parsed.username || parsed.password || (parsed.port && parsed.port !== '443')) return null;
  const itemMatch = parsed.pathname.match(/^\/item\/([A-Za-z0-9_-]{3,80})\/?$/);
  if (itemMatch) return {type: 'item', key: itemMatch[1], host: hostname, url: `https://${hostname}/item/${itemMatch[1]}`};
  const shopMatch = parsed.pathname.match(/^\/shop\/([A-Za-z0-9_-]{3,80})\/?$/);
  if (shopMatch) return {type: 'shop', key: shopMatch[1], host: hostname, url: `https://${hostname}/shop/${shopMatch[1]}`};
  return null;
}

const SHOP_GOODS_TYPES = [
  {value: 'card', label: '卡密商品'},
  {value: 'article', label: '文章商品'},
  {value: 'resource', label: '资源商品'},
  {value: 'equity', label: '权益商品'},
];

function getVisitorId() {
  const cached = window.localStorage.getItem('visitorId');
  if (cached) return cached;
  const value = Math.random().toString(36).slice(2, 11);
  window.localStorage.setItem('visitorId', value);
  return value;
}

function needsBrowserVerification(shop) {
  return /WAF|无法解析|HTML 页面|HTML页面/.test(shop.last_attempt?.error || '');
}

function browserSyncSummary(result) {
  if (result?.summary && typeof result.summary === 'object') return result.summary;
  const successfulEntry = Array.isArray(result?.results)
    ? result.results.find(entry => entry?.ok && entry.data && typeof entry.data === 'object')
    : null;
  return successfulEntry?.data || null;
}

function browserSyncFailure(result) {
  const failedEntry = Array.isArray(result?.results)
    ? result.results.find(entry => entry && entry.ok === false)
    : null;
  return failedEntry?.error || result?.detail || '浏览器会话同步失败';
}

async function request(path, options = {}, {auth = true} = {}) {
  const headers = new Headers(options.headers || {});
  if (auth && apiAuthToken && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${apiAuthToken}`);
  const requestOptions = {...options, headers, credentials: options.credentials || 'include'};
  const soundRequest = taskCompletions.begin(path, options.method);
  const response = await fetch(`${API}${path}`, requestOptions);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(payload.detail || '请求失败');
    error.status = response.status;
    error.payload = payload;
    error.code = payload.code || '';
    error.retryable = payload.retryable === true;
    if (auth && response.status === 401 && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('ldxp-auth-expired', {detail: payload}));
    }
    throw error;
  }
  if (!options.signal?.aborted) {
    try { taskCompletions.observe(soundRequest,payload); } catch { /* Optional audio never changes a request result. */ }
  }
  return payload;
}

function cardImportVerificationPatch(result) {
  const verification = result?.import_verification || {};
  const expected = Math.max(0, Number(verification.expected || 0));
  const matched = Math.max(0, Number(verification.matched || 0));
  const failed = Math.max(Number(verification.failed || 0), expected - matched, 0);
  const confirmed = Boolean(verification.confirmed);
  return {
    status: confirmed ? 'success' : 'failed',
    stage: confirmed ? 'done' : 'ready',
    success_count: matched,
    failed_count: failed,
    message: confirmed ? `推送并核验成功，共 ${matched} 个账号` : `推送后仅核验 ${matched}/${expected} 个账号`,
    details: {
      new_account_ids: Array.isArray(verification.new_account_ids) ? verification.new_account_ids : [],
      missing_accounts: Array.isArray(verification.missing) ? verification.missing : [],
    },
  };
}

function intervalOptionLabel(value) {
  const seconds = Number(value || 0);
  const normalizedSeconds = Number.isFinite(seconds) ? seconds : 60;
  return `每 ${Math.max(1, Math.ceil(normalizedSeconds / 60))} 分钟`;
}

const INTERVAL_CHOICES = MONITOR_INTERVAL_OPTIONS.map(value => ({value, label:intervalOptionLabel(value)}));
const PRODUCT_STATES = [
  {value:'all', label:'全部商品'}, {value:'enabled', label:'监控中'}, {value:'paused', label:'已暂停'},
  {value:'in_stock', label:'有货'}, {value:'out_of_stock', label:'缺货'}, {value:'changed', label:'价格变化'},
  {value:'failed', label:'异常（不含未上架）'}, {value:'error', label:'全部抓取异常'},
];

function MonitorIntervalSelect({value, onChange, label, disabled}) {
  const seconds = Math.max(60, Number(value) || 60);
  // Display a previously saved custom interval without offering new nonstandard values.
  const options = MONITOR_INTERVAL_OPTIONS.includes(seconds) ? INTERVAL_CHOICES
    : [{value:seconds, label:intervalOptionLabel(seconds), disabled:true}, ...INTERVAL_CHOICES];
  return <AtlasSelect className="ms-period" icon={<TimerReset size={14}/>} value={seconds} label={label}
    options={options} onChange={onChange} disabled={disabled}/>;
}

function CategoryChoice({state, value, onChange, onRetry}) {
  const fallback = state.loading ? '正在读取分类…' : state.error ? '全部分类（读取失败，可重试）'
    : state.token && !state.categories.length ? '全部分类（暂无子分类）' : '全部分类';
  const options = [{value:'', label:fallback}, ...state.categories.map(category => ({
    value:String(category.id), label:`${category.name} · ID ${category.id}${category.goods_count ? ` · ${category.goods_count} 件` : ''}`,
  }))];
  return <div className="shop-category-field">
    <label htmlFor="monitor-category"><span>商品分类{state.token && ` · ${state.token}`}</span></label>
    <div className="shop-category-control">
      <AtlasSelect id="monitor-category" label="选择店铺商品分类" value={value} onChange={onChange} options={options}
        description={state.error || '按店铺公开分类选择同步范围'} icon={state.loading && <RefreshCw className="spin" size={14}/>}/>
      {state.error && <IconButton type="button" label="重新读取店铺分类" onClick={onRetry}><RefreshCw size={15}/></IconButton>}
    </div>
  </div>;
}

function StatusPill({item}) {
  if (itemIsUnlisted(item)) {
    return <span className="pill paused"><span className="dot"/>未上架</span>;
  }
  if (item.last_attempt?.status === 'error') {
    return <span className="pill error"><AlertCircle size={12}/>抓取异常</span>;
  }
  if (!item.latest) return <span className="pill neutral"><Clock3 size={12}/>等待数据</span>;
  if (item.latest.sale_status === 'on_sale') return <span className="pill live"><span className="dot"/>在售</span>;
  return <span className="pill neutral"><Clock3 size={12}/>状态未知</span>;
}

function Tooltip({label, children, placement = 'top'}) {
  if (!label) return children;
  const child = React.Children.only(children);
  const className = [child.props.className, 'tooltip-anchor'].filter(Boolean).join(' ');
  return React.cloneElement(child, {
    className,
    title: undefined,
    'data-tooltip': label,
    'data-tooltip-placement': placement,
  });
}

function IconButton({label, children, tone = '', ...props}) {
  return <Tooltip label={label}>
    <button className={`icon-button ${tone}`} aria-label={label} {...props}>{children}</button>
  </Tooltip>;
}

function shopGoodsTypeLabel(value) {
  return SHOP_GOODS_TYPES.find(option => option.value === value)?.label || value || '卡密商品';
}

function shopCategoryLabel(shop) {
  if (!shop?.category_id) return '全部分类';
  return shop.category_name ? `${shop.category_name} · ID ${shop.category_id}` : `ID ${shop.category_id}`;
}

// Keep the catalog order independent from mutable sync timestamps.
function useStableItemOrder(items) {
  const orderRef = useRef([]);
  return useMemo(() => {
    const present = new Set(items.map(item => item.id));
    const next = orderRef.current.filter(id => present.has(id));
    const seen = new Set(next);
    items.forEach(item => {
      if (!seen.has(item.id)) {
        next.push(item.id);
        seen.add(item.id);
      }
    });
    orderRef.current = next;
    return new Map(next.map((id, index) => [id, index]));
  }, [items]);
}

function WorkspaceApp({sessionUser = null, authMode = AUTH_MODES.SELF_USE, accessPolicy = {}, onLogout, onLogin, onModeChange}) {
  const admin = isAdmin(sessionUser);
  const canManageMonitor = canManageWorkspace(sessionUser, authMode);
  const canUseReclaim = canAccessView('reclaim', sessionUser, authMode, accessPolicy);
  const canUseSub2Api = canAccessView('sub2api', sessionUser, authMode, accessPolicy);
  const readOnly = !canManageMonitor;
  const [items, setItems] = useState([]);
  const [shops, setShops] = useState([]);
  const [preorders, setPreorders] = useState([]);
  const [preorderDraft, setPreorderDraft] = useState(null);
  const [sourceMode, setSourceMode] = useState('shop');
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [intervalSeconds, setIntervalSeconds] = useState(300);
  const [categoryId, setCategoryId] = useState('');
  const [goodsType, setGoodsType] = useState('card');
  const [shopCategoryState, setShopCategoryState] = useState({token: '', goodsType: 'card', categories: [], loading: false, error: ''});
  const [shopCategoryRetry, setShopCategoryRetry] = useState(0);
  const [shopFilter, setShopFilter] = useState(null);
  const [shopQuery, setShopQuery] = useState('');
  const [shopStatusFilter, setShopStatusFilter] = useState('all');
  const [productQuery, setProductQuery] = useState('');
  const [productStatusFilter, setProductStatusFilter] = useState('all');
  const [productPage, setProductPage] = useState(1);
  const [productPageSize, setProductPageSize] = useState(DEFAULT_PRODUCT_PAGE_SIZE);
  const [checkedIds, setCheckedIds] = useState([]);
  const [checkedShopIds, setCheckedShopIds] = useState([]);
  const [shopDeleteConfirm, setShopDeleteConfirm] = useState(null);
  const [selectedId, setSelectedId] = useState(null);
  const [overviewOpen, setOverviewOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  const [history, setHistory] = useState([]);
  const [historyTrend, setHistoryTrend] = useState([]);
  const [historyMeta, setHistoryMeta] = useState({total: 0, page: 1, page_size: 10, stats: {}});
  const [historyFilters, setHistoryFilters] = useState({query: '', startDate: '', endDate: '', status: 'all', stock: 'all'});
  const [historyRequestFilters, setHistoryRequestFilters] = useState(historyFilters);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);
  const [historyBusy, setHistoryBusy] = useState(false);
  const historyRequestVersion = useRef(0);
  const [historyRefresh, setHistoryRefresh] = useState(0);
  const [cart, setCart] = useState([]);
  const [contact, setContact] = useState({contact: '', note: ''});
  const [queryPassword, setQueryPassword] = useState('');
  const [savedCheckout, setSavedCheckout] = useState({contact: '', note: '', query_password: '', channel_id: 1, coupon_code: '', storage_mode: 'local'});
  const [couponCode, setCouponCode] = useState('');
  const [checkoutStorageMode, setCheckoutStorageMode] = useState('local');
  const [checkoutPrompt, setCheckoutPrompt] = useState(null);
  const [review, setReview] = useState(null);
  const checkoutLock = useRef(false);
  const [chosenId, chooseItem] = useState(null);
  const [paymentChannel, setPaymentChannel] = useState(1);
  const shopPanel = useRef(null);
  const productPanel = useRef(null);
  const [activeView, setActiveView] = useState('products');
  const marketMemory = useRef(null);
  const marketObservations = useRef(new Map());
  const [settingsTab, setSettingsTab] = useState('basic');
  const [sub2apiSection, setSub2apiSection] = useState(DEFAULT_SUB2API_SECTION);
  React.useLayoutEffect(() => {
    window.scrollTo({top: 0, behavior: 'instant'});
  }, [activeView, sub2apiSection]);
  const [redeemConfig, setRedeemConfig] = useState({base_url: ''});
  const [cardCodes, setCardCodes] = useState('');
  const [reclaimResult, setReclaimResult] = useState(null);
  const [reclaimBusy, setReclaimBusy] = useState(false);
  const [reclaimPayload, setReclaimPayload] = useState(null);
  // 2026-12-22 · 401 一键复活工作台状态（旧卡密状态保留供存量分区使用）
  const [reviveAccounts, setReviveAccounts] = useState([]);
  const [reviveSummary, setReviveSummary] = useState({});
  const [reviveLoading, setReviveLoading] = useState(false);
  const [reviveBusy, setReviveBusy] = useState(false);
  const [reviveResult, setReviveResult] = useState(null);
  const [reviveOnlyError, setReviveOnlyError] = useState(true);
  const [reviveSelected, setReviveSelected] = useState([]);
  const [sub2apiConfig, setSub2apiConfig] = useState({base_url: ''});
  const [sub2apiAdminKey, setSub2apiAdminKey] = useState('');
  const [sub2apiPayload, setSub2apiPayload] = useState(null);
  const [sub2apiFileName, setSub2apiFileName] = useState('');
  const sub2apiJsonSources = useRef(new WeakMap());
  const sub2apiJsonReadVersion = useRef(0);
  const sub2apiJsonReadPending = useRef(0);
  const [sub2apiJsonReading, setSub2apiJsonReading] = useState(false);
  const sub2apiImportLock = useRef(false);
  const [jsonImportHistory, setJsonImportHistory] = useState(readJsonImportHistory);
  const [jsonHistoryStored, setJsonHistoryStored] = useState(true);
  const [jsonHandoffTick, setJsonHandoffTick] = useState(0);
  useEffect(() => { setJsonHistoryStored(saveJsonImportHistory(jsonImportHistory)); }, [jsonImportHistory]);
  const [sub2apiResult, setSub2apiResult] = useState(null);
  const [sub2apiBusy, setSub2apiBusy] = useState(false);
  const [sub2apiOptionsBusy, setSub2apiOptionsBusy] = useState(false);
  const [sub2apiOptions, setSub2apiOptions] = useState({loaded: false, proxies: [], groups: [], proxy_count: 0, group_count: 0, monitor: null});
  const [sub2apiProxyChoice, setSub2apiProxyChoice] = useState('json');
  const [sub2apiGroupIds, setSub2apiGroupIds] = useState([]);
  const [sub2apiCodexFingerprintMode, setSub2apiCodexFingerprintMode] = useState('off');
  const [sub2apiCardAssignment, setSub2apiCardAssignment] = useState(readSub2ApiCardAssignment);
  const [sub2apiReclaimBusy, setSub2apiReclaimBusy] = useState(false);
  const [sub2apiReclaimResult, setSub2apiReclaimResult] = useState(null);
  const [sub2apiRetryBusy, setSub2apiRetryBusy] = useState(false);
  const [sub2apiAutomationRetryResult, setSub2apiAutomationRetryResult] = useState(null);
  const [sub2apiReclaimOrderNos, setSub2apiReclaimOrderNos] = useState([]);
  const [sub2apiCardCodes, setSub2apiCardCodes] = useState('');
  const [sub2apiCardMode, setSub2apiCardMode] = useState('manual');
  const [sub2apiCardBusy, setSub2apiCardBusy] = useState(false);
  const [sub2apiCardFlow, setSub2apiCardFlow] = useState({stage: 'idle'});
  const [sub2apiCardHistory, setSub2apiCardHistory] = useState(EMPTY_CARD_IMPORT_HISTORY);
  const [sub2apiCardHistoryFilter, setSub2apiCardHistoryFilter] = useState('all');
  const [sub2apiCardHistoryPage, setSub2apiCardHistoryPage] = useState(1);
  const [sub2apiCardHistoryPageSize, setSub2apiCardHistoryPageSize] = useState(10);
  const [sub2apiCardHistoryBusy, setSub2apiCardHistoryBusy] = useState(false);
  const [sub2apiCardHistoryActions, setSub2apiCardHistoryActions] = useState({});
  const cardHistoryVersion = useRef(0);
  const accountsVersion = useRef(0);
  const sub2apiCardHistoryFilterRef = useRef('all');
  const sub2apiCardHistoryPageRef = useRef(1);
  const sub2apiCardHistoryPageSizeRef = useRef(10);
  const [sub2apiAccounts, setSub2apiAccounts] = useState({items: [], total: 0, page: 1, page_size: 10, pages: 1, usage: {}, usage_errors: {}});
  const [sub2apiAccountFilters, setSub2apiAccountFilters] = useState({search: '', status: '', platform: ''});
  const accountTarget = useRef({page: 1, pageSize: 10, filters: sub2apiAccountFilters});
  const [sub2apiAccountReading, setSub2apiAccountReading] = useState(false);
  const [sub2apiAccountError, setSub2apiAccountError] = useState('');
  const [sub2apiAccountActions, setSub2apiAccountActions] = useState({});
  const [sub2apiAccountDeleteConfirm, setSub2apiAccountDeleteConfirm] = useState(null);
  const sub2apiAccountDeleteLock = useRef(false);
  const [sub2apiTestedAccounts, setSub2apiTestedAccounts] = useState({});
  const [sub2apiAccountRefresh, setSub2apiAccountRefresh] = useState({running: false, phase: 'idle', completed: 0, total: 0, failed: 0});
  const [savingConnection, setSavingConnection] = useState(false);
  const sub2apiAccountBusy = sub2apiAccountReading || sub2apiAccountRefresh.running || savingConnection;
  const accountActionRunning = sub2apiAccountRefresh.running || Object.values(sub2apiAccountActions).some(Boolean);
  const sub2apiAccountRefreshRef = useRef(false);
  const [sub2apiAutomation, setSub2apiAutomation] = useState(DEFAULT_SUB2API_AUTOMATION);
  const [sub2apiAutomationState, setSub2apiAutomationState] = useState(null);
  const [sub2apiAutomationBusy, setSub2apiAutomationBusy] = useState(false);
  const [shopBatchSyncIntervalSeconds, setShopBatchSyncIntervalSeconds] = useState(DEFAULT_SHOP_BATCH_SYNC_INTERVAL_SECONDS);
  const [busy, setBusy] = useState({});
  const [verificationShopId, setVerificationShopId] = useState(null);
  const [verificationBatch, setVerificationBatch] = useState(() => ({...EMPTY_SHOP_WAF_STATE}));
  const verificationBatchRef = useRef({...EMPTY_SHOP_WAF_STATE});
  const verificationStartBusy = useRef(false);
  const verificationPollBusy = useRef(false);
  const verificationCompleteBusy = useRef(false);
  const [serviceOnline, setServiceOnline] = useState(false);
  const [featureLoadState, setFeatureLoadState] = useState({
    monitor: {status: 'loading', error: ''},
    reclaim: {status: 'idle', error: ''},
    sub2api: {status: 'idle', error: ''},
  });
  const [featureLoadAttempt, setFeatureLoadAttempt] = useState({monitor: 0, reclaim: 0, sub2api: 0});
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const toastLayer = useRef(null);
  const preorderLoaded = useRef(false);
  const knownTriggeredPreorders = useRef(new Set());
  const monitorLastLoadedAt = useRef(0);
  const shopBatchRequestRunning = useRef(false);
  const redeemConfigLoaded = useRef(false);
  const stableItemOrder = useStableItemOrder(items);

  useEffect(() => {
    if (!canAccessView(activeView, sessionUser, authMode, accessPolicy)) {
      setActiveView(defaultViewFor(sessionUser, authMode));
    }
  }, [activeView, authMode, sessionUser, accessPolicy]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SUB2API_CARD_ASSIGNMENT_KEY, JSON.stringify(sub2apiCardAssignment));
    } catch {
      // Browser storage can be disabled; the in-memory settings still apply.
    }
  }, [sub2apiCardAssignment]);

  useEffect(() => {
    const parsed = parseStorefrontUrl(url);
    if (sourceMode !== 'shop' || parsed?.type !== 'shop') {
      setShopCategoryState({token: '', goodsType, categories: [], loading: false, error: ''});
      return undefined;
    }

    const token = parsed.key;
    const canonicalUrl = parsed.url;
    let cancelled = false;
    setCategoryId('');
    setShopCategoryState({token, goodsType, categories: [], loading: true, error: ''});
    const timer = window.setTimeout(async () => {
      try {
        const result = await request('/shops/categories', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({url: canonicalUrl, goods_type: goodsType}),
        });
        if (!cancelled) setShopCategoryState({token: result.token || token, goodsType, categories: result.categories || [], loading: false, error: ''});
      } catch (error) {
        if (!cancelled) setShopCategoryState({token, goodsType, categories: [], loading: false, error: error.message});
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [goodsType, shopCategoryRetry, sourceMode, url]);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  // 让「操作提示」位于浏览器顶层（高于原生 dialog 弹窗），每次新提示都重新置顶。
  React.useLayoutEffect(() => {
    const host = toastLayer.current;
    if (!host || !toast) return;
    if (host.matches?.(':popover-open')) host.hidePopover();
    host.showPopover?.();
  }, [toast?.id]);

  useEffect(() => {
    const syncTooltips = () => {
      const titleNodes = document.querySelectorAll('[title]');
      titleNodes.forEach(node => {
        const label = node.getAttribute('title');
        if (!label) {
          node.removeAttribute('title');
          return;
        }
        node.dataset.tooltip = label;
        node.dataset.tooltipPlacement = node.dataset.tooltipPlacement || 'top';
        node.classList.add('tooltip-anchor');
        node.removeAttribute('title');
      });

      document.querySelectorAll('.nav-list button, .topbar-actions button').forEach(node => {
        if (node.dataset.tooltip) return;
        const label = node.getAttribute('aria-label') || node.textContent.trim();
        if (!label) return;
        node.dataset.tooltip = label;
        node.dataset.tooltipPlacement = 'top';
        node.classList.add('tooltip-anchor');
      });
    };

    syncTooltips();
    const observer = new MutationObserver(syncTooltips);
    observer.observe(document.body, {attributes: true, attributeFilter: ['title'], childList: true, subtree: true});
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const drawerOpen = overviewOpen || detailOpen;
    document.body.classList.toggle('drawer-open', drawerOpen);
    const closeOnEscape = event => {
      if (event.key !== 'Escape' || event.repeat || event.isComposing || event.defaultPrevented) return;
      if (review || document.querySelector('dialog[open]')) return;
      if (checkoutPrompt) {
        if (!checkoutLock.current) {
          setCheckoutPrompt(null);
          checkoutPrompt.returnTo?.focus({preventScroll:true});
        }
        return;
      }
      if (detailOpen) setDetailOpen(false);
      else if (overviewOpen) setOverviewOpen(false);
    };
    if (drawerOpen || checkoutPrompt) window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.classList.remove('drawer-open');
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [detailOpen, overviewOpen, review, checkoutPrompt]);

  const notify = (content, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const normalizedContent = typeof content === 'string'
      ? content.replace(/娴嬭瘯/g, '刷新状态').replace(/閫氳繃/g, '成功').replace(/澶辫触/g, '失败')
      : content;
    const notice = typeof normalizedContent === 'string'
      ? {message: normalizedContent, type, duration: type === 'error' ? 6000 : 5000}
      : {
          ...normalizedContent,
          type: normalizedContent?.type || type,
          duration: (normalizedContent?.type || type) === 'error'
            ? Math.max(normalizedContent?.duration || 6000, 6000)
            : (normalizedContent?.duration || 6000)
        };
    setToast({id, ...notice});
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => {
      setToast(current => current?.id === id ? null : current);
    }, notice.duration);
  };

  const appearance = useAppearance(notify);
  const workspace = useRef(null);
  useWorkspaceMotion(workspace, activeView === 'sub2api' ? `${activeView}:${sub2apiSection}` : activeView);

  const dismissToast = () => {
    window.clearTimeout(toastTimer.current);
    toastTimer.current = null;
    setToast(null);
  };

  const setFeatureStatus = (feature, status, error = '') => {
    setFeatureLoadState(current => ({...current, [feature]: {status, error}}));
  };

  const retryFeature = feature => {
    setFeatureStatus(feature, 'idle');
    setFeatureLoadAttempt(current => ({...current, [feature]: current[feature] + 1}));
  };

  const loadSub2ApiAutomation = async ({syncSettings = false, quiet = true} = {}) => {
    try {
      const result = await request('/sub2api/automation');
      setSub2apiAutomationState(result.state || null);
      if (syncSettings && result.settings) {
        setSub2apiAutomation(result.settings);
        setSub2apiProxyChoice(result.settings.proxy_id ? `proxy:${result.settings.proxy_id}` : 'none');
        setSub2apiGroupIds(Array.isArray(result.settings.group_ids) ? result.settings.group_ids : []);
        setSub2apiCodexFingerprintMode(result.settings.codex_fingerprint_mode || 'off');
      }
      return result;
    } catch (error) {
      if (!quiet) notify(error.message, 'error');
      return null;
    }
  };

  const loadItems = async ({quiet = false} = {}) => {
    try {
      // Ordinary users can browse public monitor data, but only administrators
      // need the preorder management feed. Keep the read-only workspace from
      // depending on an admin-only endpoint when an older backend is used.
      const [data, shopData, preorderData] = await Promise.all([
        request('/watches'),
        request('/shops'),
        canManageMonitor ? request('/preorders') : Promise.resolve([]),
      ]);
      collectLatest(marketObservations.current, data);
      setItems(data);
      setShops(shopData);
      setCheckedShopIds(current => current.filter(id => shopData.some(shop => shop.id === id)));
      const triggeredIds = new Set(preorderData.filter(entry => entry.status === 'triggered').map(entry => entry.id));
      if (preorderLoaded.current) {
        const triggered = preorderData.find(entry => entry.status === 'triggered' && !knownTriggeredPreorders.current.has(entry.id));
        if (triggered) notify(`${triggered.title} 已创建支付链接`);
      }
      knownTriggeredPreorders.current = triggeredIds;
      preorderLoaded.current = true;
      setPreorders(preorderData);
      setServiceOnline(true);
      setSelectedId(current => current ?? data[0]?.id ?? null);
      monitorLastLoadedAt.current = Date.now();
      return {ok: true};
    } catch (error) {
      setServiceOnline(false);
      if (!quiet) notify(error.message, 'error');
      return {ok: false, error: error.message};
    }
  };

  const loadMonitorPolicy = async () => {
    try {
      const health = await request('/health');
      const interval = normalizeShopBatchSyncInterval(health.shop_batch_sync_interval_seconds);
      setShopBatchSyncIntervalSeconds(interval);
      return interval;
    } catch {
      return DEFAULT_SHOP_BATCH_SYNC_INTERVAL_SECONDS;
    }
  };

  const loadHistory = async id => {
    const requestVersion = ++historyRequestVersion.current;
    // The drawer samples the latest 25 captures, never a filtered journal page.
    const scope = detailOpen ? 'detail' : 'journal';
    const page = detailOpen ? 1 : historyPage;
    const pageSize = detailOpen ? 25 : historyPageSize;
    const filters = detailOpen ? {status:'all', stock:'all', query:''} : historyRequestFilters;
    if (!id) {
      setHistory([]);
      setHistoryTrend([]);
      setHistoryMeta({scope, total: 0, page: 1, page_size: pageSize, stats: {}});
      setHistoryBusy(false);
      return;
    }
    setHistoryBusy(true);
    try {
      const params = new URLSearchParams({
        limit: String(pageSize),
        offset: String((page - 1) * pageSize),
        status: filters.status,
        stock: filters.stock,
      });
      if (filters.query.trim()) params.set('query', filters.query.trim());
      if (filters.startDate) params.set('start_date', filters.startDate);
      if (filters.endDate) params.set('end_date', filters.endDate);
      const payload = await request(`/watches/${id}/history?${params.toString()}`);
      if (requestVersion !== historyRequestVersion.current) return;
      const result = Array.isArray(payload)
        ? {items: payload, trend: payload, total: payload.length, page: 1, page_size: payload.length || pageSize, stats: {}}
        : payload;
      if (!filters.query.trim() && filters.stock === 'all' && filters.status === 'all') {
        collectHistory(marketObservations.current, id, result.trend || result.items);
      }
      setHistory(result.items || []);
      setHistoryTrend(result.trend || result.items || []);
      setHistoryMeta({watchId: id, scope, total: Number(result.total || 0), page: Number(result.page || page), page_size: Number(result.page_size || pageSize), stats: result.stats || {}});
    } catch {
      if (requestVersion !== historyRequestVersion.current) return;
      setHistory([]);
      setHistoryTrend([]);
      setHistoryMeta({watchId: id, scope, failed:true, total: 0, page, page_size: pageSize, stats: {}});
    } finally {
      if (requestVersion === historyRequestVersion.current) setHistoryBusy(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    setFeatureStatus('monitor', 'loading');
    const loadCheckout = async () => {
      try {
        const config = await request('/settings/checkout');
        if (cancelled) return;
        let browserConfig = null;
        try {
          const raw = window.localStorage.getItem(CHECKOUT_PROFILE_KEY);
          browserConfig = raw ? JSON.parse(raw) : null;
        } catch {
          browserConfig = null;
        }
        const selected = browserConfig?.storage_mode === 'browser' ? browserConfig : config;
        const profile = {
          contact: selected.contact || '',
          note: selected.note || '',
          query_password: selected.query_password || '',
          channel_id: Number(selected.channel_id || 1),
          coupon_code: selected.coupon_code || '',
          storage_mode: selected.storage_mode === 'browser' ? 'browser' : 'local',
        };
        setContact({contact: profile.contact, note: profile.note});
        setQueryPassword(profile.query_password);
        setPaymentChannel(profile.channel_id);
        setCouponCode(profile.coupon_code);
        setCheckoutStorageMode(profile.storage_mode);
        setSavedCheckout(profile);
      } catch {
        // Checkout settings are optional for browsing the monitoring workspace.
      }
    };
    Promise.all([loadItems(), loadCheckout(), loadMonitorPolicy()]).then(([result]) => {
      if (!cancelled) setFeatureStatus('monitor', result.ok ? 'ready' : 'error', result.error || '');
    });
    return () => { cancelled = true; };
  }, [canManageMonitor, featureLoadAttempt.monitor]);

  useEffect(() => {
    const feature = activeView === 'reclaim' || activeView === 'sub2api' ? activeView : null;
    if (!feature || featureLoadState[feature].status !== 'idle') return undefined;
    // A permission change can render this effect once before the navigation
    // guard switches away from a now-inaccessible view. Avoid issuing a
    // request that would immediately expire the user's session.
    if ((feature === 'reclaim' && !canUseReclaim) || (feature === 'sub2api' && !canUseSub2Api)) {
      return undefined;
    }
    FEATURE_MODULE_LOADERS[feature]();
    setFeatureStatus(feature, 'loading');
    const loadFeatureData = async () => {
      try {
        if (feature === 'reclaim') {
          // 复活页也读取连接状态：不加载配置会把「已配置密钥」误报成「未配置」。
          const [data, config] = await Promise.all([
            request('/sub2api/revive/accounts'),
            canManageMonitor ? request('/sub2api/config') : Promise.resolve(null),
          ]);
          if (config) setSub2apiConfig(config);
          setReviveAccounts(Array.isArray(data.accounts) ? data.accounts : []);
          setReviveSummary(data.summary || {});
          if (data.ok === false) setReviveResult({ok: false, error: data.error || '读取复活账号失败'});
        } else {
          const [redeem, config, automationResult] = await Promise.all([
            canUseReclaim && !redeemConfigLoaded.current ? request('/redeem/config') : Promise.resolve(null),
            // External ordinary users can import through the server-side
            // configuration, but must not depend on the admin configuration
            // endpoint just to render the import surface.
            canManageMonitor ? request('/sub2api/config') : Promise.resolve(null),
            canManageMonitor ? request('/sub2api/automation') : Promise.resolve({state: null}),
          ]);
          if (redeem) {
            setRedeemConfig(redeem);
            redeemConfigLoaded.current = true;
          }
          if (config) setSub2apiConfig(config);
          setSub2apiAutomationState(automationResult.state || null);
          if (automationResult.settings) {
            setSub2apiAutomation(automationResult.settings);
            setSub2apiProxyChoice(automationResult.settings.proxy_id ? `proxy:${automationResult.settings.proxy_id}` : 'none');
            setSub2apiGroupIds(Array.isArray(automationResult.settings.group_ids) ? automationResult.settings.group_ids : []);
            setSub2apiCodexFingerprintMode(automationResult.settings.codex_fingerprint_mode || 'off');
          }
        }
        setFeatureStatus(feature, 'ready');
      } catch (error) {
        setFeatureStatus(feature, 'error', error.message);
      }
    };
    loadFeatureData();
    return undefined;
  }, [activeView, featureLoadAttempt.reclaim, featureLoadAttempt.sub2api, canUseReclaim, canUseSub2Api, canManageMonitor]);

  useEffect(() => {
    sub2apiCardHistoryFilterRef.current = sub2apiCardHistoryFilter;
    sub2apiCardHistoryPageRef.current = sub2apiCardHistoryPage;
    sub2apiCardHistoryPageSizeRef.current = sub2apiCardHistoryPageSize;
    if (activeView === 'sub2api' && sub2apiSection === 'cards' && featureLoadState.sub2api.status === 'ready') {
      loadSub2ApiCardHistory({
        status: sub2apiCardHistoryFilter,
        page: sub2apiCardHistoryPage,
        pageSize: sub2apiCardHistoryPageSize,
      });
    }
  }, [activeView, sub2apiSection, featureLoadState.sub2api.status, sub2apiCardHistoryFilter, sub2apiCardHistoryPage, sub2apiCardHistoryPageSize]);

  useEffect(() => {
    if (activeView !== 'sub2api' || featureLoadState.sub2api.status !== 'ready') return undefined;
    if (sub2apiConfig.admin_key_set) loadSub2ApiOptions({quiet: true});
    const stateTimer = canManageMonitor && sub2apiSection === 'automation' ? window.setInterval(() => loadSub2ApiAutomation(), 5000) : null;
    return () => { if (stateTimer) window.clearInterval(stateTimer); };
  }, [activeView, sub2apiSection, featureLoadState.sub2api.status, sub2apiConfig.base_url, sub2apiConfig.admin_key_set, canManageMonitor]);

  // A background refresh must not reset pagination or replay filters from an old render.
  useEffect(() => {
    if (activeView !== 'sub2api' || featureLoadState.sub2api.status !== 'ready') return;
    const monitorTimer = window.setInterval(() => {
      if (canManageMonitor && sub2apiConfig.admin_key_set) {
        loadSub2ApiOptions({quiet: true});
        if (sub2apiSection === 'accounts' && !sub2apiAccountBusy) loadSub2ApiAccounts({quiet: true});
      }
    }, 60000);
    return () => window.clearInterval(monitorTimer);
  }, [activeView, sub2apiSection, featureLoadState.sub2api.status, sub2apiConfig.base_url, sub2apiConfig.admin_key_set,
    canManageMonitor, sub2apiAccountBusy, sub2apiAccounts.page, sub2apiAccountFilters]);

  useEffect(() => {
    if (!savingConnection && canManageMonitor && activeView === 'sub2api' && sub2apiSection === 'accounts' && featureLoadState.sub2api.status === 'ready' && sub2apiConfig.admin_key_set) {
      const changedSearch = accountTarget.current.filters.search !== sub2apiAccountFilters.search;
      accountTarget.current = {...accountTarget.current, page: 1, filters: sub2apiAccountFilters};
      // Invalidate immediately, including during the debounce window. Never let an old request end the new loading state.
      const version = ++accountsVersion.current;
      setSub2apiAccountReading(true);
      setSub2apiAccountError('');
      const timer = window.setTimeout(() => {
        if (version === accountsVersion.current) loadSub2ApiAccounts({quiet: true});
      }, changedSearch && sub2apiAccountFilters.search ? 230 : 0);
      return () => {
        window.clearTimeout(timer);
        accountsVersion.current++;
        setSub2apiAccountReading(false);
      };
    }
  }, [savingConnection, canManageMonitor, activeView, sub2apiSection, featureLoadState.sub2api.status, sub2apiConfig.admin_key_set, sub2apiConfig.base_url, sub2apiAccountFilters.search, sub2apiAccountFilters.status, sub2apiAccountFilters.platform]);

  const fastestInterval = [...items, ...shops, ...preorders.filter(entry => entry.enabled)]
    .filter(item => item.enabled)
    .reduce((fastest, item) => Math.min(fastest, Number(item.interval_seconds || 60)), 60);
  const dashboardRefreshMs = fastestInterval <= 5 ? 1000 : fastestInterval <= 30 ? 3000 : 5000;
  const withMonitorTools = ['products', 'monitor', 'history', 'shopPrices'].includes(activeView);
  const monitorSurfaceActive = withMonitorTools || detailOpen || overviewOpen;

  useEffect(() => {
    if (featureLoadState.monitor.status !== 'ready' || !monitorSurfaceActive) return undefined;
    if (Date.now() - monitorLastLoadedAt.current > 1000) loadItems({quiet: true});
    const timer = window.setInterval(() => loadItems({quiet: true}), dashboardRefreshMs);
    return () => window.clearInterval(timer);
  }, [dashboardRefreshMs, featureLoadState.monitor.status, monitorSurfaceActive]);

  useEffect(() => {
    const timer = window.setTimeout(() => setHistoryRequestFilters(historyFilters), 250);
    return () => window.clearTimeout(timer);
  }, [historyFilters]);

  useEffect(() => {
    const shouldLoadHistory = featureLoadState.monitor.status === 'ready' && (activeView === 'history' || detailOpen);
    if (!shouldLoadHistory) {
      historyRequestVersion.current += 1;
      setHistoryBusy(false);
      return;
    }
    loadHistory(selectedId);
  }, [activeView, detailOpen, featureLoadState.monitor.status, selectedId, items.find(item => item.id === selectedId)?.last_run, historyRequestFilters, historyPage, historyPageSize, historyRefresh]);

  const selected = items.find(item => item.id === selectedId) || null;
  const latest = selected?.latest;
  // Keep the filter predicate stable when only the theme or a drawer changes.
  const {enabledShops, itemMonitoringEnabled, shopFailures} = useMemo(() => {
    const enabledShops = shops.filter(shop => shop.enabled);
    const enabledShopIds = new Set(enabledShops.map(shop => shop.id));
    const itemMonitoringEnabled = item => item.shops?.length
      ? item.shops.some(shop => enabledShopIds.has(shop.id))
      : item.enabled;
    const shopFailures = shops.filter(shop => shop.last_attempt?.status === 'error').length;
    return {enabledShops, itemMonitoringEnabled, shopFailures};
  }, [shops]);
  const {monitored, saleCount, changes, failures} = useMemo(() => {
    let monitored = 0, saleCount = 0, changes = 0, failures = 0;
    for (const item of items) {
      if (itemMonitoringEnabled(item)) monitored++;
      if (item.latest?.sale_status === 'on_sale') saleCount++;
      if (item.price_changed) changes++;
      if (item.last_attempt?.status === 'error' && !itemIsUnlisted(item)) failures++;
    }
    return {monitored, saleCount, changes, failures};
  }, [items, itemMonitoringEnabled]);
  const normalizedShopQuery = shopQuery.trim().toLocaleLowerCase('zh-CN');
  const filteredShops = useMemo(() => shops.filter(shop => {
    const matchesQuery = !normalizedShopQuery || [shop.name, shop.token, shop.category_id, shop.category_name, shop.goods_type, shopGoodsTypeLabel(shop.goods_type)]
      .some(value => String(value || '').toLocaleLowerCase('zh-CN').includes(normalizedShopQuery));
    const matchesStatus = shopStatusFilter === 'all'
      || (shopStatusFilter === 'enabled' && shop.enabled)
      || (shopStatusFilter === 'paused' && !shop.enabled)
      || (shopStatusFilter === 'error' && shop.last_attempt?.status === 'error');
    return matchesQuery && matchesStatus;
  }), [shops, normalizedShopQuery, shopStatusFilter]);
  const normalizedProductQuery = productQuery.trim().toLocaleLowerCase('zh-CN');
  const shopScopedItems = useMemo(() => shopFilter
    ? items.filter(item => item.shops?.some(shop => shop.id === shopFilter))
    : items, [items, shopFilter]);
  const filteredProductItems = useMemo(() => shopScopedItems.filter(item => {
    const matchesQuery = !normalizedProductQuery || [
      item.latest?.title,
      item.name,
      item.url,
      ...(item.shops || []).flatMap(shop => [shop.name, shop.token]),
    ].some(value => String(value || '').toLocaleLowerCase('zh-CN').includes(normalizedProductQuery));
    const stock = itemStock(item);
    const matchesStatus = productStatusFilter === 'all'
      || (productStatusFilter === 'enabled' && itemMonitoringEnabled(item))
      || (productStatusFilter === 'paused' && !itemMonitoringEnabled(item))
      || (productStatusFilter === 'changed' && item.price_changed)
      || (productStatusFilter === 'failed' && item.last_attempt?.status === 'error' && !itemIsUnlisted(item))
      || (productStatusFilter === 'error' && item.last_attempt?.status === 'error')
      || (productStatusFilter === 'in_stock' && stock.key === 'in')
      || (productStatusFilter === 'out_of_stock' && stock.key === 'out');
    return matchesQuery && matchesStatus;
  }), [itemMonitoringEnabled, normalizedProductQuery, productStatusFilter, shopScopedItems]);
  const productTotalPages = productPageCount(filteredProductItems.length, productPageSize);
  const visibleItems = useMemo(() => paginateProducts(filteredProductItems, productPage, productPageSize), [filteredProductItems, productPage, productPageSize]);
  useEffect(() => {
    setProductPage(1);
  }, [productQuery, productStatusFilter, shopFilter]);
  useEffect(() => {
    setProductPage(current => clampProductPage(current, filteredProductItems.length, productPageSize));
  }, [filteredProductItems.length, productPageSize]);
  const lines = useMemo(() => purchaseLines(items, cart), [items, cart]);
  const line = lines.length === 1 && chosenId === null ? lines[0] : lines.find(row => row.watchId === chosenId);
  useEffect(() => {
    if (chosenId !== null && !cart.some(row => row.watch_id === chosenId)) {
      // If a chosen item disappeared, require an explicit pick even when only one is left.
      chooseItem(cart.length ? 'removed' : null);
    }
  }, [cart, chosenId]);
  const totalCart = cart.reduce((sum, entry) => sum + entry.quantity, 0);
  const estimatedTotal = lines.reduce((sum, row) => sum + (row.price ?? 0) * row.quantity, 0);
  const visibleCheckedIds = visibleItems.filter(item => checkedIds.includes(item.id)).map(item => item.id);
  const allVisibleChecked = visibleItems.length > 0 && visibleCheckedIds.length === visibleItems.length;
  const validCheckedShopIds = shops.filter(shop => checkedShopIds.includes(shop.id)).map(shop => shop.id);
  const visibleCheckedShopIds = filteredShops.filter(shop => checkedShopIds.includes(shop.id)).map(shop => shop.id);
  const allVisibleShopsChecked = filteredShops.length > 0 && visibleCheckedShopIds.length === filteredShops.length;
  const wafShopIds = shops.filter(shop => shop.enabled && needsBrowserVerification(shop)).map(shop => shop.id);
  const batchVerificationPending = shopWafSessionActive(verificationBatch);
  const singleShopSyncBusy = Object.entries(busy).some(([key, value]) => value && /^shop-\d+$/.test(key));
  const singleProductSyncBusy = Object.entries(busy).some(([key, value]) => value && /^fetch-\d+$/.test(key));
  const shopBatchBusy = Boolean(busy.fetchAll || busy.shopBatchSync);
  const shopSyncBusy = shopBatchBusy || singleShopSyncBusy || singleProductSyncBusy;
  const monitorBusy = {...busy, syncLocked: shopSyncBusy || batchVerificationPending};
  const preorderByWatch = new Map(preorders.map(entry => [entry.watch_id, entry]));
  const displayedPreorders = preorders.filter(entry => entry.status !== 'cancelled');

  const addWatch = async event => {
    event.preventDefault();
    if (shopBatchRequestRunning.current) return;
    setBusy(value => ({...value, add: true}));
    try {
      const parsedUrl = parseStorefrontUrl(url);
      const isShop = parsedUrl?.type === 'shop' ? true : parsedUrl?.type === 'item' ? false : sourceMode === 'shop';
      const normalizedUrl = parsedUrl?.url || url;
      const result = await request(isShop ? '/shops' : '/watches', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          url: normalizedUrl,
          name,
          interval_seconds: intervalSeconds,
          category_id: isShop ? categoryId : undefined,
          category_name: isShop ? shopCategoryState.categories.find(category => String(category.id) === String(categoryId))?.name || '' : undefined,
          goods_type: isShop ? goodsType : undefined,
        }),
      });
      setName('');
      setUrl('');
      await loadItems({quiet: true});
      if (!isShop) setSelectedId(result.id);
      const shopDiscovery = result.shop_discovery || result.snapshot?.shop_discovery;
      const discoveredShop = shopDiscovery?.shop;
      notify(isShop
        ? (result.summary?.status === 'success' ? `店铺已同步，导入 ${result.summary.product_count} 个商品` : '店铺已加入，首次同步暂未成功')
        : (result.snapshot?.status === 'success'
          ? (discoveredShop
            ? `商品已添加并关联店铺：${discoveredShop.name || discoveredShop.token}`
            : '商品已添加，暂未识别所属店铺')
          : '商品已加入，首次抓取暂未成功'));
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, add: false}));
    }
  };

  const changeSourceMode = mode => {
    setSourceMode(mode);
    setUrl('');
    if (mode === 'shop') {
      setIntervalSeconds(300);
      setCategoryId('');
    } else {
      setIntervalSeconds(60);
    }
  };

  const changeSourceUrl = value => {
    const parsed = parseStorefrontUrl(value);
    setUrl(parsed?.url || value);
    if (parsed?.type === 'shop' && sourceMode !== 'shop') {
      setSourceMode('shop');
      setIntervalSeconds(300);
      setCategoryId('');
    } else if (parsed?.type === 'item' && sourceMode !== 'item') {
      setSourceMode('item');
      setIntervalSeconds(60);
    }
  };

  const fetchShop = async id => {
    if (shopBatchRequestRunning.current) return;
    shopBatchRequestRunning.current = true;
    setBusy(value => ({...value, [`shop-${id}`]: true}));
    try {
      const result = await request(`/shops/${id}/fetch`, {method: 'POST'});
      await loadItems({quiet: true});
      notify(`店铺同步完成，共 ${result.product_count} 个商品`);
    } catch (error) {
      await loadItems({quiet: true});
      notify(error.message, 'error');
    } finally {
      shopBatchRequestRunning.current = false;
      setBusy(value => ({...value, [`shop-${id}`]: false}));
    }
  };

  const updateShop = async (shop, patch) => {
    if (shopBatchRequestRunning.current) return;
    const next = {...shop, ...patch};
    const intervalChanged = Number(next.interval_seconds) !== Number(shop.interval_seconds);
    setShops(current => current.map(value => value.id === shop.id ? next : value));
    if (intervalChanged) {
      setItems(current => current.map(item => item.shops?.some(link => link.id === shop.id)
        ? {...item, interval_seconds: next.interval_seconds}
        : item));
    }
    setBusy(value => ({...value, [`shop-save-${shop.id}`]: true}));
    try {
      const result = await request(`/shops/${shop.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(next),
      });
      if (intervalChanged) {
        await loadItems({quiet: true});
        notify(`店铺频率已更新为每 ${intervalLabel(result.interval_seconds)}，同步 ${result.synced_product_count} 个商品`);
      }
    } catch (error) {
      await loadItems({quiet: true});
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, [`shop-save-${shop.id}`]: false}));
    }
  };

  const removeShop = shop => {
    if (shopBatchRequestRunning.current || !shop?.id) return;
    setShopDeleteConfirm({kind: 'single', shop});
  };

  const executeRemoveShop = async shop => {
    if (!shop?.id) return;
    try {
      await request(`/shops/${shop.id}`, {method: 'DELETE'});
      if (shopFilter === shop.id) setShopFilter(null);
      setCheckedShopIds(current => current.filter(id => id !== shop.id));
      await loadItems({quiet: true});
      notify('店铺监控及其独占商品已删除');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const toggleShopChecked = id => {
    setCheckedShopIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  };

  const toggleAllVisibleShops = () => {
    const visibleIds = filteredShops.map(shop => shop.id);
    setCheckedShopIds(current => allVisibleShopsChecked
      ? current.filter(id => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])]);
  };

  const removeCheckedShops = () => {
    if (shopBatchRequestRunning.current || !validCheckedShopIds.length) return;
    setShopDeleteConfirm({kind: 'batch', ids: [...validCheckedShopIds]});
  };

  const executeRemoveCheckedShops = async ids => {
    if (!ids?.length) return;
    setBusy(value => ({...value, shopBatchDelete: true}));
    try {
      const result = await request('/shops/batch-delete', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ids}),
      });
      if (ids.includes(shopFilter)) setShopFilter(null);
      setCheckedShopIds(current => current.filter(id => !ids.includes(id)));
      await loadItems({quiet: true});
      notify(`已删除 ${result.deleted_count} 个店铺监控及其独占商品`);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, shopBatchDelete: false}));
    }
  };

  const confirmShopDelete = async () => {
    const pending = shopDeleteConfirm;
    if (!pending) return;
    setShopDeleteConfirm(null);
    if (pending.kind === 'single') await executeRemoveShop(pending.shop);
    else await executeRemoveCheckedShops(pending.ids);
  };

  const fetchOne = async id => {
    if (shopBatchRequestRunning.current) return;
    shopBatchRequestRunning.current = true;
    setBusy(value => ({...value, [`fetch-${id}`]: true}));
    try {
      const result = await request(`/watches/${id}/fetch`, {method: 'POST'});
      await loadItems({quiet: true});
      // Re-read the current selection, not the ID captured before an asynchronous refresh.
      setHistoryRefresh(value=>value+1);
      notify(result.price_changed
        ? `价格发生变化：${money(result.previous_price)} → ${money(result.price)}`
        : result.refresh_source === 'shop' ? `所属店铺已同步，当前库存 ${result.stock_label}` : '商品信息已更新');
    } catch (error) {
      await loadItems({quiet: true});
      notify(error.message, 'error');
    } finally {
      shopBatchRequestRunning.current = false;
      setBusy(value => ({...value, [`fetch-${id}`]: false}));
    }
  };

  const fetchAll = async () => {
    if (shopBatchRequestRunning.current) return;
    shopBatchRequestRunning.current = true;
    setBusy(value => ({...value, fetchAll: true}));
    try {
      // Refresh shops first through the throttled server-side queue. The
      // following item pass excludes shop-linked products, avoiding a second
      // upstream request for the same shop.
      const shopResult = await request('/shops/fetch-all', {method: 'POST'});
      const watchResult = await request('/watches/fetch-all', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({independent_only: true}),
      });
      const shopSummary = summarizeShopBatchSync(shopResult, enabledShops.length);
      setShopBatchSyncIntervalSeconds(shopSummary.intervalSeconds);
      await loadItems({quiet: true});
      const wafIds = shopSummary.wafShopIds;
      const failed = [...(watchResult.results || []), ...(shopResult.results || [])].filter(entry => !entry.ok && !entry.waf).length;
      if (wafIds.length) {
        await startBrowserVerificationBatch(wafIds);
        if (failed) notify(`刷新完成，${failed} 项抓取失败，${wafIds.length} 个店铺等待 WAF 验证`, 'error');
      } else {
        notify(failed ? `刷新完成，${failed} 项抓取失败` : '店铺与独立商品已全部刷新', failed ? 'error' : 'info');
      }
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      shopBatchRequestRunning.current = false;
      setBusy(value => ({...value, fetchAll: false}));
    }
  };

  const syncAllShops = async () => {
    if (shopBatchRequestRunning.current) return;
    shopBatchRequestRunning.current = true;
    setBusy(value => ({...value, shopBatchSync: true}));
    try {
      const result = await request('/shops/fetch-all', {method: 'POST'});
      const summary = summarizeShopBatchSync(result, enabledShops.length);
      setShopBatchSyncIntervalSeconds(summary.intervalSeconds);
      await loadItems({quiet: true});
      const wafIds = summary.wafShopIds;
      const failed = (result.results || []).filter(entry => !entry.ok && !entry.waf).length;
      if (wafIds.length) {
        await startBrowserVerificationBatch(wafIds);
        if (failed) notify(`店铺同步完成，${summary.succeeded} 个成功、${failed} 个失败，${wafIds.length} 个等待 WAF 验证`, 'error');
      } else {
        notify(failed ? `店铺同步完成，${summary.succeeded} 个成功、${failed} 个失败` : `全部 ${summary.succeeded} 个店铺同步完成`, failed ? 'error' : 'info');
      }
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      shopBatchRequestRunning.current = false;
      setBusy(value => ({...value, shopBatchSync: false}));
    }
  };

  const updateWatch = async (item, patch) => {
    if (shopBatchRequestRunning.current) return;
    const next = {...item, ...patch};
    const intervalChanged = Number(next.interval_seconds) !== Number(item.interval_seconds);
    setItems(current => current.map(candidate => candidate.id === item.id ? next : candidate));
    setBusy(value => ({...value, [`watch-save-${item.id}`]: true}));
    try {
      const result = await request(`/watches/${item.id}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({name: next.name, enabled: next.enabled, interval_seconds: next.interval_seconds}),
      });
      if (intervalChanged) notify(`商品频率已更新为每 ${intervalLabel(result.interval_seconds)}`);
    } catch (error) {
      await loadItems({quiet: true});
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, [`watch-save-${item.id}`]: false}));
    }
  };

  const removeWatch = async item => {
    if (shopBatchRequestRunning.current) return;
    if (!window.confirm(`停止监控并删除“${item.latest?.title || item.name || item.url}”？`)) return;
    try {
      await request(`/watches/${item.id}`, {method: 'DELETE'});
      setCart(current => current.filter(entry => entry.watch_id !== item.id));
      setCheckedIds(current => current.filter(id => id !== item.id));
      if (selectedId === item.id) {
        setSelectedId(null);
        setDetailOpen(false);
      }
      await loadItems({quiet: true});
      notify('监控商品已删除');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const toggleChecked = id => {
    setCheckedIds(current => current.includes(id) ? current.filter(value => value !== id) : [...current, id]);
  };

  const toggleAllVisible = () => {
    const visibleIds = visibleItems.map(item => item.id);
    setCheckedIds(current => allVisibleChecked
      ? current.filter(id => !visibleIds.includes(id))
      : [...new Set([...current, ...visibleIds])]);
  };

  const copyLinks = async selectedItems => {
    if (!selectedItems.length) return;
    try {
      await navigator.clipboard.writeText(selectedItems.map(item => item.url).join('\n'));
      notify(selectedItems.length === 1 ? '商品链接已复制' : `已复制 ${selectedItems.length} 个商品链接`);
    } catch {
      notify('无法访问剪贴板，请检查浏览器权限', 'error');
    }
  };

  const removeChecked = async () => {
    if (shopBatchRequestRunning.current) return;
    if (!visibleCheckedIds.length) return;
    if (!window.confirm(`从本地监控目录移除 ${visibleCheckedIds.length} 个商品？店铺中的真实商品不会受影响。`)) return;
    setBusy(value => ({...value, batchDelete: true}));
    try {
      const result = await request('/watches/batch-delete', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ids: visibleCheckedIds}),
      });
      setCart(current => current.filter(entry => !visibleCheckedIds.includes(entry.watch_id)));
      if (visibleCheckedIds.includes(selectedId)) {
        setSelectedId(null);
        setDetailOpen(false);
      }
      setCheckedIds(current => current.filter(id => !visibleCheckedIds.includes(id)));
      await loadItems({quiet: true});
      notify(`已从本地目录移除 ${result.deleted_count} 个商品`);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, batchDelete: false}));
    }
  };

  const openPreorder = async () => {
    const selectedItems = visibleItems.filter(item => visibleCheckedIds.includes(item.id));
    if (!selectedItems.length) return;
    setBusy(value => ({...value, preorderRefresh: true}));
    try {
      const refreshed = await request('/watches/inventory-refresh', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({ids: selectedItems.map(item => item.id)}),
      });
      const byId = new Map(refreshed.results.map(entry => [entry.id, entry]));
      const failures = refreshed.results.filter(entry => !entry.ok);
      if (failures.length === refreshed.results.length) throw new Error(failures[0]?.error || '库存刷新失败');
      setPreorderDraft({
        enabled: false,
        interval_seconds: 60,
        items: selectedItems.map(item => {
          const entry = byId.get(item.id);
          const product = entry?.ok ? entry.data : null;
          const unlisted = itemIsUnlisted(item)
            || product?.sale_status === 'off_sale'
            || UNLISTED_ERROR_MARKERS.some(marker => String(entry?.error || '').includes(marker));
          const minimum = Math.max(1, Number(product?.limit_count || item.latest?.limit_count || 1));
          return {
            watch_id: item.id,
            title: product?.title || item.latest?.title || item.name || `商品 ${item.id}`,
            stock: unlisted ? null : product?.stock ?? null,
            stock_label: unlisted ? '未上架' : product?.stock_label || (entry?.error ? '库存刷新失败' : '数量待获取'),
            sale_status: unlisted ? 'off_sale' : product?.sale_status || item.latest?.sale_status,
            minimum,
            quantity: minimum,
          };
        }),
      });
      await loadItems({quiet: true});
      notify(failures.length ? `库存同步完成，${failures.length} 个商品刷新失败` : '已通过店铺同步最新库存', failures.length ? 'error' : 'info');
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, preorderRefresh: false}));
    }
  };

  const updatePreorderQuantity = (watchId, quantity) => {
    setPreorderDraft(current => ({
      ...current,
      items: current.items.map(entry => entry.watch_id === watchId
        ? {...entry, quantity: Math.max(entry.minimum, Math.min(99, Number(quantity) || entry.minimum))}
        : entry),
    }));
  };

  const savePreorders = async () => {
    const eligible = preorderDraft.items.filter(entry => entry.sale_status === 'on_sale' && Number(entry.stock) === 0 && entry.stock !== null);
    if (!preorderDraft.enabled) return notify('请先勾选启用自动预购', 'error');
    if (!eligible.length) return notify('所选商品没有可预购的缺货商品', 'error');
    setBusy(value => ({...value, preorder: true}));
    try {
      await request('/preorders', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          enabled: true,
          interval_seconds: preorderDraft.interval_seconds,
          items: eligible.map(entry => ({watch_id: entry.watch_id, quantity: entry.quantity})),
          ...(checkoutStorageMode === 'browser' ? {checkout_profile: {...savedCheckout, contact: contact.contact || savedCheckout.contact, query_password: queryPassword || savedCheckout.query_password, channel_id: paymentChannel}} : {}),
        }),
      });
      setPreorderDraft(null);
      setCheckedIds([]);
      await loadItems({quiet: true});
      notify(`已启用 ${eligible.length} 个自动预购监控`);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setBusy(value => ({...value, preorder: false}));
    }
  };

  const cancelPreorder = async preorder => {
    if (!window.confirm(`停止“${preorder.title}”的自动预购？`)) return;
    try {
      await request(`/preorders/${preorder.id}`, {method: 'DELETE'});
      await loadItems({quiet: true});
      notify('自动预购已停止');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const addToCart = item => {
    if (!itemPurchasable(item)) return notify(itemStock(item).key === 'out' ? '该商品当前缺货，可设置自动预购' : '该商品当前不可加入清单', 'error');
    const minimum = Math.max(1, Number(item.latest.limit_count || 1));
    setCart(current => {
      const exists = current.find(entry => entry.watch_id === item.id);
      if (exists) return current;
      return [...current, {watch_id: item.id, quantity: minimum}];
    });
    notify('已加入购买清单');
  };

  const setQuantity = (watchId, quantity) => {
    const item = items.find(candidate => candidate.id === watchId);
    const minimum = Math.max(1, Number(item?.latest?.limit_count || 1));
    setCart(current => current.map(entry => entry.watch_id === watchId
      ? {...entry, quantity: Math.max(minimum, Math.min(99, Number(quantity) || minimum))}
      : entry));
  };

  const applyVerificationBatchState = result => {
    const next = normalizeShopWafState(result, verificationBatchRef.current);
    verificationBatchRef.current = next;
    setVerificationBatch(next);
    if (shopWafSessionActive(next) && next.total === 1 && next.current_shop_id) {
      setVerificationShopId(next.current_shop_id);
    } else if (!shopWafSessionActive(next)) {
      setVerificationShopId(null);
    }
    return next;
  };

  const startBrowserVerificationBatch = async (shopIds = wafShopIds) => {
    const ids = [...new Set((shopIds || []).map(Number).filter(Number.isInteger).filter(id => id > 0))];
    if (!ids.length) return notify('当前没有需要验证的 WAF 店铺');
    if (verificationStartBusy.current || shopWafSessionActive(verificationBatchRef.current)) return notify('已有浏览器验证正在启动或进行，请先完成当前会话');
    verificationStartBusy.current = true;
    setBusy(value => ({...value, verificationBatch: true}));
    try {
      const result = await request('/shops/browser-verification/start-all', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({shop_ids: ids}),
      });
      applyVerificationBatchState(result);
      if (result.status === 'awaiting_verification') {
        notify(`批量同步已暂停，${result.completed || 0}/${result.total || ids.length} 个店铺完成${result.browser ? `，浏览器：${result.browser}` : ''}`);
      } else {
        await loadItems({quiet: true});
        notify(`批量同步完成，共 ${result.completed || ids.length} 个店铺`);
      }
      return result;
    } catch (error) {
      notify(error.message, 'error');
      return null;
    } finally {
      verificationStartBusy.current = false;
      setBusy(value => ({...value, verificationBatch: false}));
    }
  };

  const completeBrowserVerificationSession = async ({automatic = false} = {}) => {
    if (verificationCompleteBusy.current) return null;
    const active = verificationBatchRef.current;
    if (!active.challenge_id) {
      if (!automatic) notify('验证会话尚未就绪，请重新打开浏览器', 'error');
      return null;
    }
    verificationCompleteBusy.current = true;
    setBusy(value => ({...value, verificationBatch: true}));
    try {
      const result = await request('/shops/browser-verification/complete-all', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({challenge_id: active.challenge_id}),
      });
      const next = applyVerificationBatchState(result);
      if (result.status === 'awaiting_verification') {
        if (!automatic) notify(result.detail || 'WAF 验证尚未完成', 'error');
      } else if (['browser_closed', 'retry_exhausted', 'error'].includes(result.status)) {
        setVerificationShopId(null);
        notify(result.detail || '浏览器验证未完成，请重新打开验证窗口', 'error');
      } else {
        setVerificationShopId(null);
        await loadItems({quiet: true});
        const failed = Number(result.failed || 0);
        notify(
          next.total === 1
            ? failed ? browserSyncFailure(result) : '验证通过并完成店铺同步'
            : `批量验证完成，共 ${result.completed || 0} 个店铺${failed ? `，${failed} 个失败` : ''}`,
          failed ? 'error' : 'info',
        );
      }
      return result;
    } catch (error) {
      notify(error.message, 'error');
      return null;
    } finally {
      verificationCompleteBusy.current = false;
      setBusy(value => ({...value, verificationBatch: false}));
    }
  };

  const completeBrowserVerificationBatch = () => completeBrowserVerificationSession();

  const startBrowserVerification = async shop => {
    if (verificationStartBusy.current || shopWafSessionActive(verificationBatchRef.current)) return notify('已有浏览器验证正在启动或进行，请先完成当前会话');
    verificationStartBusy.current = true;
    setBusy(value => ({...value, [`verify-${shop.id}`]: true}));
    try {
      const result = await request(`/shops/${shop.id}/browser-verification/start`, {method: 'POST'});
      if (result.status === 'success') {
        const summary = browserSyncSummary(result);
        if (!summary) {
          setVerificationShopId(null);
          applyVerificationBatchState({...result, status: 'idle'});
          notify(result.failed ? browserSyncFailure(result) : '浏览器会话同步完成', result.failed ? 'error' : 'info');
          return;
        }
        if (!result.summary) result.summary = summary;
        setVerificationShopId(null);
        applyVerificationBatchState({...result, status: 'idle'});
        await loadItems({quiet: true});
        notify(`浏览器会话同步完成，共 ${result.summary.product_count} 个商品`);
      } else {
        setVerificationShopId(shop.id);
        applyVerificationBatchState(result);
        notify(result.detail);
      }
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      verificationStartBusy.current = false;
      setBusy(value => ({...value, [`verify-${shop.id}`]: false}));
    }
  };

  const completeBrowserVerification = async shop => {
    setBusy(value => ({...value, [`verify-${shop.id}`]: true}));
    try {
      return await completeBrowserVerificationSession();
    } finally {
      setBusy(value => ({...value, [`verify-${shop.id}`]: false}));
    }
  };

  useEffect(() => {
    if (!canManageMonitor || !serviceOnline || !shopWafShouldPoll(verificationBatch)) return undefined;
    let cancelled = false;
    let timer = null;
    let failureCount = 0;
    let lastErrorKey = '';
    let lastErrorNoticeAt = 0;
    const schedule = delay => {
      if (!cancelled) timer = window.setTimeout(poll, delay);
    };
    const poll = async () => {
      if (cancelled) return;
      if (verificationPollBusy.current || verificationCompleteBusy.current) {
        schedule(1000);
        return;
      }
      const expectedChallenge = verificationBatchRef.current.challenge_id;
      if (!expectedChallenge) return;
      let retryDelay = 3000;
      verificationPollBusy.current = true;
      try {
        const result = await request('/shops/browser-verification/status', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({challenge_id: expectedChallenge}),
        });
        if (cancelled || !shopWafResponseMatches(expectedChallenge, verificationBatchRef.current, result)) return;
        failureCount = 0;
        const next = applyVerificationBatchState(result);
        if (shopWafShouldComplete(next)) await completeBrowserVerificationSession({automatic: true});
        if (['browser_closed', 'retry_exhausted', 'error'].includes(next.status)) {
          notify(next.detail || '浏览器验证未完成，请重新打开', 'error');
        }
      } catch (error) {
        if (cancelled) return;
        let pollError = error;
        if (error.status === 409 && verificationBatchRef.current.challenge_id === expectedChallenge) {
          try {
            const recovered = await request('/shops/browser-verification/status', {method: 'POST'});
            if (cancelled || verificationBatchRef.current.challenge_id !== expectedChallenge) return;
            failureCount = 0;
            const next = applyVerificationBatchState(recovered);
            if (shopWafShouldComplete(next)) await completeBrowserVerificationSession({automatic: true});
            if (['browser_closed', 'retry_exhausted', 'error'].includes(next.status)) {
              notify(next.detail || '浏览器验证未完成，请重新打开', 'error');
            }
            return;
          } catch (recoveryError) {
            pollError = recoveryError;
          }
        }
        failureCount += 1;
        retryDelay = Math.min(3000 * (2 ** Math.min(failureCount - 1, 4)), 30000);
        const errorKey = `${pollError.status || 0}:${pollError.message}`;
        const now = Date.now();
        if (errorKey !== lastErrorKey || now - lastErrorNoticeAt >= 30000) {
          lastErrorKey = errorKey;
          lastErrorNoticeAt = now;
          notify(pollError.message, 'error');
        }
      } finally {
        verificationPollBusy.current = false;
        if (
          !cancelled
          && verificationBatchRef.current.challenge_id === expectedChallenge
          && shopWafShouldPoll(verificationBatchRef.current)
        ) schedule(retryDelay);
      }
    };
    schedule(800);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [canManageMonitor, serviceOnline, verificationBatch.status, verificationBatch.challenge_id]);

  useEffect(() => {
    if (!canManageMonitor || !serviceOnline) return undefined;
    let cancelled = false;
    request('/shops/browser-verification/status', {method: 'POST'})
      .then(result => {
        if (cancelled || !shopWafSessionActive(result)) return;
        const next = applyVerificationBatchState(result);
        if (next.total === 1) setVerificationShopId(next.current_shop_id);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [canManageMonitor, serviceOnline]);

  const persistCheckout = async (overrides = {}) => {
    const profile = {
      contact: String(overrides.contact ?? contact.contact ?? '').trim(),
      note: String(overrides.note ?? contact.note ?? '').trim(),
      query_password: String(overrides.query_password ?? queryPassword ?? ''),
      channel_id: Number(overrides.channel_id ?? paymentChannel ?? 1),
      coupon_code: String(overrides.coupon_code ?? couponCode ?? '').trim(),
      storage_mode: (overrides.storage_mode !== undefined ? overrides.storage_mode : checkoutStorageMode) === 'browser' ? 'browser' : 'local',
    };
    if (!profile.contact) throw new Error('请先填写联系方式');
    if (profile.storage_mode === 'browser') {
      window.localStorage.setItem(CHECKOUT_PROFILE_KEY, JSON.stringify(profile));
    } else {
      await request('/settings/checkout', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(profile),
      });
      window.localStorage.removeItem(CHECKOUT_PROFILE_KEY);
    }
    setContact({contact: profile.contact, note: profile.note});
    setQueryPassword(profile.query_password);
    setPaymentChannel(profile.channel_id);
    setCouponCode(profile.coupon_code);
    setCheckoutStorageMode(profile.storage_mode);
    setSavedCheckout(profile);
    return profile;
  };

  const saveCheckout = async () => {
    try {
      await persistCheckout();
      notify(checkoutStorageMode === 'browser' ? '购买配置已保存到浏览器缓存' : '购买配置已保存到本机');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  // A single in-flight checkout for all surfaces. Keep shop channels local to its
  // review, never write them back into the saved preference or another order.
  const draftForCheckout = () => checkoutDraft({contact, queryPassword, couponCode, paymentChannel});
  const prepareCheckout = async (target, returnTo, profile = draftForCheckout()) => {
    if (checkoutLock.current || review) return;
    if (!target?.valid) return notify('请检查商品、库存与起购数量', 'error');
    const requiresPassword = !!target.item.latest?.query_password_required;
    if (checkoutProblem(profile, requiresPassword)) {
      setCheckoutPrompt({target, requiresPassword, returnTo});
      return;
    }
    checkoutLock.current = true;
    setBusy(value => ({...value, checkout: true}));
    try {
      const result = await readCheckout(request, {watch_id:target.watchId, quantity:target.quantity}, profile);
      setReview({...result, shop:target.shop, returnTo});
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      checkoutLock.current = false;
      setBusy(value => ({...value, checkout: false}));
    }
  };

  const placeOfficialOrder = async (checkout, config, openedWindow) => {
    if (!checkout?.items?.length || checkout.items.length !== 1) throw new Error('官方支付一次仅支持一个商品');
    const item = checkout.items[0];
    if (!item.shop_token) throw new Error('未找到店铺 Token，请先从店铺同步商品');
    const problem = checkoutProblem(config, item.query_password_required);
    if (problem) throw new Error(problem);
    const sourceUrl = item.official_url || '';
    const identity = await request(`/pay/juuid?token=${encodeURIComponent(item.shop_token)}&source_url=${encodeURIComponent(sourceUrl)}`);
    const result = await request('/pay/order', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        items: [{goods_key: item.goods_key || String(item.watch_id), quantity: item.quantity}],
        channel_id: config.channel_id,
        contact: config.contact,
        query_password: item.query_password_required ? config.query_password : '',
        coupon_code: config.coupon_code || '',
        juuid: identity.juuid,
        referer: item.official_url,
        visitor_id: getVisitorId(),
      }),
    });
    setReview(current => current === checkout ? {...current, order:{...result, identity_source:identity.source}, error:''} : current);
    if (openedWindow && !openedWindow.closed) {
      openedWindow.location.href = result.payment_url;
      openedWindow.focus();
    } else {
      window.open(result.payment_url, '_blank', 'noopener,noreferrer');
    }
    notify(`官方订单 ${result.trade_no} 已创建，支付页已打开`);
    return result;
  };

  const createOfficialOrder = async channelId => {
    if (checkoutLock.current || !review || review.reason || review.order || !review.channels.some(option => option.value === channelId)) return;
    checkoutLock.current = true;
    setBusy(value => ({...value, officialOrder:true}));
    let openedWindow;
    try {
      openedWindow = window.open('', '_blank');
      if (openedWindow) openedWindow.opener = null;
      await placeOfficialOrder(review, {...review.draft, channel_id:channelId}, openedWindow);
    } catch (error) {
      if (openedWindow && !openedWindow.closed) openedWindow.close();
      setReview(current => current === review ? {...current, error:error.message} : current);
    } finally {
      checkoutLock.current = false;
      setBusy(value => ({...value, officialOrder:false}));
    }
  };

  const oneClickBuy = async item => {
    if (checkoutLock.current || review || checkoutPrompt) return;
    const quantity = Math.max(1, Math.ceil(Number(item.latest?.limit_count) || 1));
    const [target] = purchaseLines([item], [{watch_id:item.id, quantity}]);
    if (!target.valid) return notify('请先检查报价、库存和商品起购量', 'error');
    const profile = draftForCheckout();
    const returnTo = document.activeElement;
    const requiresPassword = !!item.latest?.query_password_required;
    if (checkoutProblem(profile, requiresPassword)) {
      setCheckoutPrompt({target, requiresPassword, returnTo});
      return;
    }
    checkoutLock.current = true;
    setBusy(value => ({...value, officialOrder:true, [`buy-${item.id}`]:true}));
    let openedWindow;
    try {
      openedWindow = window.open('', '_blank');
      if (openedWindow) openedWindow.opener = null;
      const result = await readCheckout(request, {watch_id:item.id, quantity}, profile);
      const checkout = {...result, shop:target.shop, returnTo};
      setReview(checkout);
      if (checkout.channelId == null) {
        openedWindow?.close();
        return; // No automatic payment fallback to a different channel.
      }
      await placeOfficialOrder(checkout, profile, openedWindow);
    } catch (error) {
      if (openedWindow && !openedWindow.closed) openedWindow.close();
      setReview(current => current ? {...current, error:error.message} : current);
      notify(error.message, 'error');
    } finally {
      checkoutLock.current = false;
      setBusy(value => ({...value, officialOrder:false, [`buy-${item.id}`]:false}));
    }
  };

  const submitCheckoutPrompt = async () => {
    if (!checkoutPrompt || checkoutLock.current) return;
    const problem = checkoutProblem(draftForCheckout(), checkoutPrompt.requiresPassword);
    if (problem) return notify(problem, 'error');
    checkoutLock.current = true;
    setBusy(value => ({...value, checkoutSaving:true}));
    let profile;
    try {
      profile = await persistCheckout();
    } catch (error) {
      notify(error.message, 'error');
      return;
    } finally {
      checkoutLock.current = false;
      setBusy(value => ({...value, checkoutSaving:false}));
    }
    setCheckoutPrompt(null);
    await prepareCheckout(checkoutPrompt.target, checkoutPrompt.returnTo, profile);
  };

  const normalizedCardCodes = () => [...new Set(cardCodes.split(/[\s,，]+/).map(value => value.trim()).filter(Boolean))];

  const runReclaim = async (action, overrideCodes = null) => {
    const codes = Array.isArray(overrideCodes)
      ? [...new Set(overrideCodes.map(value => String(value).trim()).filter(Boolean))]
      : normalizedCardCodes();
    if (!codes.length) return notify('请先输入卡密，每行一个', 'error');
    if (codes.length > 100) return notify('一次最多检测 100 个卡密', 'error');
    setReclaimBusy(true);
    try {
      const path = action === 'health' ? '/redeem/health-check' : action === 'reclaim' ? '/redeem/reclaim' : '/redeem/progress';
      const result = await request(path, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({card_codes: codes, mode: '401'}),
      });
      setReclaimResult({...result, reclaim_action: action});
      if (action === 'reclaim') notify('401 找回任务已提交');
      else if (action === 'progress') notify('找回进度已刷新');
      else notify(`检测完成：${result.need_reclaim || 0} 个需要找回`);
    } catch (error) {
      const failed = {
        ...reclaimErrorResult(error, action === 'reclaim' ? reclaimResult || {} : {}),
        reclaim_action: action,
      };
      setReclaimResult(failed);
      notify(failed.recovery_message, 'error');
    } finally {
      setReclaimBusy(false);
    }
  };

  // 2026-12-22 · 登录一键复活：列表读取与触发立即返回，进度走后台日志镜像。
  const loadReviveAccounts = async ({silent = false} = {}) => {
    if (!silent) setReviveLoading(true);
    try {
      const data = await request('/sub2api/revive/accounts');
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      setReviveAccounts(accounts);
      setReviveSummary(data.summary || {});
      setReviveSelected(current => current.filter(email =>
        accounts.some(item => item.email === email && item.reviveState === 'error' && item.canRevive)));
      if (data.ok === false) {
        if (!silent) setReviveResult({ok: false, error: data.error || '读取复活账号失败'});
      } else if (!silent) {
        setReviveResult(null);
      }
      return data;
    } catch (error) {
      if (!silent) {
        setReviveResult({ok: false, error: error.message});
        notify(error.message, 'error');
      }
      return {ok: false, error: error.message};
    } finally {
      if (!silent) setReviveLoading(false);
    }
  };

  const reviveOne = async (account, smsLink = '') => {
    setReviveBusy(true);
    try {
      const result = await request('/sub2api/revive/one', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({id: account.remote?.id, smsLink}),
      });
      setReviveResult(result);
      if (result.ok) notify(result.via === 'refresh' ? `${account.email} 续期复活成功` : `${account.email} 已启动登录复活`);
      else notify(result.error || '复活失败', 'error');
      if (result.via === 'refresh') await loadReviveAccounts({silent: true});
      return result;
    } catch (error) {
      const failed = {ok: false, error: error.message, email: account.email};
      setReviveResult(failed);
      notify(error.message, 'error');
      return failed;
    } finally {
      setReviveBusy(false);
    }
  };

  const reviveBatch = async (emails, smsLink = '') => {
    setReviveBusy(true);
    try {
      const result = await request('/sub2api/revive/batch', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({emails, smsLink}),
      });
      setReviveResult(result);
      setReviveSelected([]);
      notify(result.ok ? `已提交 ${emails.length} 个账号复活` : (result.error || '复活提交失败'), result.ok ? 'info' : 'error');
      return result;
    } catch (error) {
      const failed = {ok: false, error: error.message};
      setReviveResult(failed);
      notify(error.message, 'error');
      return failed;
    } finally {
      setReviveBusy(false);
    }
  };

  // 登录复活在引擎后台执行：受理后轻间隔静默刷新列表，不覆盖回执与用户选择。
  useEffect(() => {
    const watching = reviveResult && (
      reviveResult.started || reviveResult.via === 'relogin'
      || (reviveResult.ok === true && reviveResult.revive === true)
    );
    if (activeView !== 'reclaim' || featureLoadState.reclaim.status !== 'ready' || !watching) return undefined;
    const timer = window.setInterval(() => loadReviveAccounts({silent: true}), 15000);
    return () => window.clearInterval(timer);
  }, [activeView, featureLoadState.reclaim.status, reviveResult]);

  const stageRecoveredPayloads = (payloads, {download = true} = {}) => {
    const usable = (payloads || []).filter(item => item?.data && Array.isArray(item.data.accounts) && item.data.accounts.length);
    if (!usable.length) return null;
    const merged = {
      type: 'sub2api-data',
      version: 1,
      accounts: usable.flatMap(item => item.data.accounts),
      proxies: usable.flatMap(item => Array.isArray(item.data.proxies) ? item.data.proxies : []),
    };
    const filename = usable.length === 1
      ? (usable[0].filename || '找回结果.json')
      : `找回结果-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    sub2apiJsonReadVersion.current++;
    sub2apiJsonReadPending.current = 0;
    setSub2apiJsonReading(false);
    setReclaimPayload(merged);
    setSub2apiPayload(merged);
    setSub2apiFileName(filename);
    setSub2apiResult(null);
    const orderNos = [...new Set(usable.map(item => item?.task?.order_no).filter(Boolean).map(String))].slice(0, 100);
    setSub2apiReclaimOrderNos(orderNos);
    if (download) {
      const original = usable.length === 1 && usable[0].content_base64
        ? Uint8Array.from(window.atob(usable[0].content_base64), value => value.charCodeAt(0))
        : JSON.stringify(merged, null, 2);
      const blob = new Blob([original], {type: 'application/json'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    return {accounts: merged.accounts.length, files: usable.length, filename, payload: merged, orderNos};
  };

  const downloadReclaimed = async task => {
    try {
      const result = await request('/redeem/download', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({order_no: task.order_no, download_token: task.download_token}),
      });
      const staged = stageRecoveredPayloads([result]);
      if (!staged) throw new Error('找回文件不包含可导入账号');
      notify(`找回 JSON 已下载，${staged.accounts} 个账号已放入一键导入区`);
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const saveRedeemConfig = async () => {
    try {
      const saved = await request('/redeem/config', {
        method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(redeemConfig),
      });
      setRedeemConfig(saved);
      notify('401 服务地址已保存');
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const loadSub2ApiFiles = async (fileList, {origin = 'upload', signal} = {}) => {
    if (sub2apiImportLock.current || sub2apiBusy || sub2apiCardBusy) { notify('正在处理账号，请等待当前任务完成', 'warning'); return false; }
    const version = ++sub2apiJsonReadVersion.current;
    const files = Array.from(fileList || []);
    if (!files.length) return false;
    if (files.length > 50) { notify('一次最多导入 50 个 JSON 文件', 'error'); return false; }
    if (files.some(file => file.size > 8 * 1024 * 1024)) { notify('单个 JSON 文件不能超过 8 MB', 'error'); return false; }
    if (files.reduce((total, file) => total + file.size, 0) > 24 * 1024 * 1024) { notify('JSON 文件总大小不能超过 24 MB', 'error'); return false; }
    sub2apiJsonReadPending.current = version;
    setSub2apiJsonReading(true);
    try {
      const parsedFiles = await Promise.all(files.map(async file => {
        let parsed;
        try { parsed = JSON.parse(await file.text()); }
        catch { throw new Error(`${file.name} 不是有效的 JSON 文件`); }
        if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.accounts)) throw new Error(`${file.name} 必须包含 accounts 数组`);
        if (!parsed.accounts.length) throw new Error(`${file.name} 的 accounts 不能为空`);
        if (parsed.proxies !== undefined && !Array.isArray(parsed.proxies)) throw new Error(`${file.name} 的 proxies 必须是数组`);
        return parsed;
      }));
      const merged = {
        type: 'sub2api-data',
        version: 1,
        accounts: parsedFiles.flatMap(item => item.accounts),
        proxies: parsedFiles.flatMap(item => Array.isArray(item.proxies) ? item.proxies : []),
      };
      if (merged.accounts.length > 5000 || merged.proxies.length > 5000) throw new Error('合并后的账号或代理数量不能超过 5000 个');
      signal?.throwIfAborted();
      if (version !== sub2apiJsonReadVersion.current) return false;
      sub2apiJsonSources.current.set(merged, {origin, files:files.map(file => file.name)});
      setSub2apiPayload(merged);
      setSub2apiFileName(files.length === 1 ? files[0].name : `${files.length} 个 JSON 文件`);
      setSub2apiResult(null);
      setSub2apiReclaimOrderNos([]);
      notify(`已合并 ${files.length} 个文件、${merged.accounts.length} 个账号，等待确认导入`);
      return true;
    } catch (error) {
      if (signal?.aborted || version !== sub2apiJsonReadVersion.current) return false;
      setSub2apiPayload(null);
      setSub2apiFileName('');
      notify(error.message || 'JSON 文件解析失败', 'error');
      return false;
    } finally {
      if (sub2apiJsonReadPending.current === version) {
        sub2apiJsonReadPending.current = 0;
        setSub2apiJsonReading(false);
      }
    }
  };

  const parseSub2ApiFile = event => {
    loadSub2ApiFiles(event.target.files);
    event.target.value = '';
  };

  // Both settings surfaces share the same write and cache boundary. An in-flight test must
  // finish on the connection on which it started, even when the user leaves the register.
  const saveSub2ApiConnection = async payload => {
    if (savingConnection || accountActionRunning || sub2apiAccountRefreshRef.current) throw new Error('请等待账号操作完成再保存连接');
    setSavingConnection(true);
    try {
      const saved = await request('/sub2api/config', {
        method: 'PUT', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      if (!saved || typeof saved.admin_key_set !== 'boolean') throw new Error('未收到完整的连接设置，请重新读取');
      setSub2apiConfig(saved);
      // IDs can repeat across connections. Never display or act on the old register after switching.
      accountsVersion.current++;
      setSub2apiAccountReading(false);
      setSub2apiAccountError('');
      setSub2apiTestedAccounts({});
      setSub2apiAccountActions({});
      setSub2apiAccountRefresh({running: false, phase: 'idle', completed: 0, total: 0, failed: 0});
      accountTarget.current = {...accountTarget.current, page: 1};
      setSub2apiAccounts({items: [], total: 0, page: 1, page_size: accountTarget.current.pageSize, pages: 1});
      setSub2apiAdminKey('');
      return saved;
    } finally { setSavingConnection(false); }
  };

  const saveSub2ApiConfig = async () => {
    try {
      await saveSub2ApiConnection({base_url: sub2apiConfig.base_url, admin_key: sub2apiAdminKey});
      notify('Sub2API 配置已保存');
      await loadSub2ApiOptions({quiet: true});
    } catch (error) {
      notify(error.message, 'error');
    }
  };

  const loadSub2ApiOptions = async ({quiet = false} = {}) => {
    setSub2apiOptionsBusy(true);
    try {
      const options = await request('/sub2api/options');
      setSub2apiOptions({...options, loaded: true});
      const validGroup = groupId => options.groups.some(group => group.id === groupId);
      const normalizeProxyChoice = current => {
        if (current === 'json' || current === 'none') return current;
        return options.proxies.some(proxy => `proxy:${proxy.id}` === current) ? current : 'none';
      };
      setSub2apiGroupIds(current => current.filter(validGroup));
      setSub2apiProxyChoice(normalizeProxyChoice);
      setSub2apiCardAssignment(current => ({
        ...current,
        proxy_choice: normalizeProxyChoice(current.proxy_choice),
        group_ids: current.group_ids.filter(validGroup),
      }));
      if (!quiet) notify(`已加载 ${options.proxy_count} 个代理、${options.group_count} 个分组`);
      return options;
    } catch (error) {
      setSub2apiOptions(current => ({...current, loaded: false}));
      if (!quiet) notify(error.message, 'error');
      return null;
    } finally {
      setSub2apiOptionsBusy(false);
    }
  };

  const loadSub2ApiAccounts = async ({page, pageSize, quiet = false} = {}) => {
    if (!sub2apiConfig.admin_key_set) return null;
    const version = ++accountsVersion.current;
    const target = accountTarget.current;
    accountTarget.current = {...target, page: page ?? target.page, pageSize: pageSize ?? target.pageSize};
    setSub2apiAccountReading(true);
    setSub2apiAccountError('');
    try {
      const result = await readAccountPage(request, accountTarget.current, () => version === accountsVersion.current);
      if (!result || version !== accountsVersion.current) return null;
      accountTarget.current = {...accountTarget.current, page: result.page};
      setSub2apiAccounts(result);
      return result;
    } catch (error) {
      if (version !== accountsVersion.current) return null;
      const message = error.status === 404
        ? '账号列表接口未加载，请重启 TIDEMARK 服务后刷新页面'
        : '暂时无法读取账号列表，请重试';
      setSub2apiAccountError(message);
      if (!quiet) notify(message, 'error');
      return null;
    } finally {
      if (version === accountsVersion.current) setSub2apiAccountReading(false);
    }
  };

  const testSub2ApiAccount = async account => {
    if (savingConnection || sub2apiAccountRefreshRef.current) return;
    const id = Number(account?.id);
    if (!Number.isInteger(id) || id < 1) return;
    setSub2apiAccountActions(current => ({...current, [id]: 'test'}));
    try {
      const tested = await request(`/sub2api/accounts/${id}/test`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
      setSub2apiTestedAccounts(current => ({...current, [id]: {...tested, tested_at: new Date().toISOString()}}));
      notify(tested.ok
        ? `${account.name || `账号 ${id}`} 测试通过，状态已同步`
        : `${account.name || `账号 ${id}`} 测试失败：${tested.message || 'Sub2API 未返回原因'}`,
      tested.ok ? 'info' : 'error');
    } catch (error) {
      setSub2apiTestedAccounts(current => ({...current, [id]: {ok: false, message: error.message, tested_at: new Date().toISOString()}}));
      notify(error.message, 'error');
    } finally {
      await loadSub2ApiAccounts({quiet: true});
      setSub2apiAccountActions(current => ({...current, [id]: null}));
    }
  };

  const refreshAllSub2ApiAccounts = async () => {
    if (!sub2apiConfig.admin_key_set || accountActionRunning || savingConnection || sub2apiAccountRefreshRef.current) return;
    sub2apiAccountRefreshRef.current = true;
    setSub2apiAccountRefresh({running: true, phase: 'collecting', completed: 0, total: 0, failed: 0});
    setSub2apiAccountError('');
    try {
      const accountIds = new Set();
      let page = 1;
      let pages = 1;
      while (page <= pages) {
        const params = new URLSearchParams({page: String(page), page_size: '100'});
        const result = await request(`/sub2api/accounts?${params.toString()}`);
        (Array.isArray(result?.items) ? result.items : []).forEach(account => {
          const id = Number(account?.id);
          if (Number.isInteger(id) && id > 0) accountIds.add(id);
        });
        pages = Math.max(1, Number(result?.pages) || 1);
        page += 1;
      }
      const ids = [...accountIds];
      let completed = 0;
      let failed = 0;
      setSub2apiAccountRefresh({running: true, phase: 'refreshing', completed: 0, total: ids.length, failed: 0});
      for (const id of ids) {
        setSub2apiAccountActions(current => ({...current, [id]: 'test'}));
        try {
          const tested = await request(`/sub2api/accounts/${id}/test`, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'});
          setSub2apiTestedAccounts(current => ({...current, [id]: {...tested, tested_at: new Date().toISOString()}}));
          if (!tested.ok) failed += 1;
        } catch (error) {
          failed += 1;
          setSub2apiTestedAccounts(current => ({...current, [id]: {ok: false, message: error.message, tested_at: new Date().toISOString()}}));
        }
        setSub2apiAccountActions(current => ({...current, [id]: null}));
        completed += 1;
        setSub2apiAccountRefresh({running: true, phase: 'refreshing', completed, total: ids.length, failed});
        if (completed < ids.length) await new Promise(resolve => window.setTimeout(resolve, 120));
      }
      await loadSub2ApiAccounts({quiet: true});
      setSub2apiAccountRefresh({running: false, phase: 'complete', completed, total: ids.length, failed});
      notify(ids.length ? `已刷新 ${ids.length} 个账号状态${failed ? `，${failed} 个失败` : ''}` : '暂无可刷新的账号');
    } catch {
      setSub2apiAccountRefresh({running: false, phase: 'error', completed: 0, total: 0, failed: 0});
      notify('全量测试未完成，请检查连接后重试', 'error');
    } finally {
      sub2apiAccountRefreshRef.current = false;
    }
  };

  const copySub2ApiAccountName = async account => {
    const name = String(account?.name || `账号 ${account?.id || ''}`).trim();
    try {
      await navigator.clipboard.writeText(name);
      notify(`已复制账号名称：${name}`);
    } catch (error) {
      notify('无法访问剪贴板，请检查浏览器权限', 'error');
    }
  };

  const deleteSub2ApiAccount = account => {
    if (savingConnection || sub2apiAccountRefreshRef.current || sub2apiAccountActions[account?.id] || sub2apiAccountDeleteLock.current) return;
    const id = Number(account?.id);
    if (!Number.isInteger(id) || id < 1) return;
    setSub2apiAccountDeleteConfirm({id, name: String(account.name || id), baseUrl: sub2apiConfig.base_url});
  };

  const confirmSub2ApiAccountDelete = async () => {
    const pending = sub2apiAccountDeleteConfirm;
    if (!pending || sub2apiAccountDeleteLock.current) return;
    if (savingConnection || sub2apiAccountRefreshRef.current || sub2apiAccountActions[pending.id] || pending.baseUrl !== sub2apiConfig.base_url) {
      setSub2apiAccountDeleteConfirm(null);
      notify('账号操作或连接已变化，请重新选择要删除的账号', 'warning');
      return;
    }
    const id = pending.id;
    sub2apiAccountDeleteLock.current = true;
    setSub2apiAccountDeleteConfirm(null);
    setSub2apiAccountActions(current => ({...current, [id]: 'delete'}));
    try {
      await request(`/sub2api/accounts/${id}`, {method: 'DELETE'});
      notify('Sub2API 账号已删除');
      await Promise.all([loadSub2ApiAccounts({quiet: true}), loadSub2ApiOptions({quiet: true})]);
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      sub2apiAccountDeleteLock.current = false;
      setSub2apiAccountActions(current => ({...current, [id]: null}));
    }
  };

  const testSub2Api = async () => {
    setSub2apiBusy(true);
    try {
      const result = await request('/sub2api/test', {method: 'POST'});
      setSub2apiResult(result);
      notify(result.ok ? 'Sub2API 连接成功' : `Sub2API 返回 HTTP ${result.upstream_status}`, result.ok ? 'info' : 'error');
      if (result.ok) await loadSub2ApiOptions({quiet: true});
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSub2apiBusy(false);
    }
  };

  const reclaimErrorResult = (error, previous = {}) => {
    const payload = error?.payload && typeof error.payload === 'object' ? error.payload : {};
    const message = payload.recovery_message || payload.detail || error?.message || '401 找回请求失败';
    return {
      ...previous,
      ...payload,
      ok: false,
      outcome: 'error',
      recovery_status: 'error',
      recovery_ok: false,
      recovery_message: message,
      detail: message,
      retryable_card_codes: Array.isArray(payload.retryable_card_codes)
        ? payload.retryable_card_codes
        : Array.isArray(previous.retryable_card_codes) ? previous.retryable_card_codes : [],
      retry_available: typeof payload.retry_available === 'boolean'
        ? payload.retry_available
        : Array.isArray(payload.retryable_card_codes)
          ? payload.retryable_card_codes.length > 0
          : Boolean(previous.retry_available),
    };
  };

  const retryLegacyReclaim = async sourceResult => {
    const model = sourceResult && Array.isArray(sourceResult.retryCodes)
      ? sourceResult
      : normalizeSub2ApiRecoveryResult(sourceResult || reclaimResult);
    if (!model.retryAvailable || !model.retryCodes.length) {
      notify('当前没有可重新找回的项目', 'info');
      return;
    }
    await runReclaim('reclaim', model.retryCodes);
  };

  const pollSub2ApiReclaim = async (initial, codes, {excludeOrderNos = [], onResult = () => {}} = {}) => {
    const progressBody = {card_codes: codes};
    if (Array.isArray(excludeOrderNos) && excludeOrderNos.length) progressBody.exclude_order_nos = excludeOrderNos;
    const polling = await pollForReclaimDownloads({
      initialResponse: initial,
      requestProgress: () => request('/sub2api/reclaim-progress', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(progressBody),
      }),
      onSnapshot: snapshot => {
        const merged = recoveryResultForProgress(initial, snapshot.response || snapshot.progress, snapshot);
        onResult(merged);
      },
    });
    const final = recoveryResultForProgress(initial, polling.response || polling.progress, {
      ...polling,
      downloads: polling.downloads,
      timeoutMs: CARD_RECLAIM_POLL_TIMEOUT_MS,
    });
    return {polling, final};
  };

  const reclaimSub2Api401 = async () => {
    setSub2apiReclaimBusy(true);
    setSub2apiReclaimResult(null);
    try {
      const initial = await request('/sub2api/reclaim-401', {method: 'POST'});
      setSub2apiReclaimResult(initial);
      const initialModel = normalizeSub2ApiRecoveryResult(initial);
      const allCodes = Array.isArray(initial.reclaim_card_codes)
        ? [...new Set(initial.reclaim_card_codes.map(value => String(value).trim()).filter(Boolean))]
        : [];
      const active = Number(initialModel.summary.active || 0);
      const needsDownload = Number(initialModel.summary.done || 0) > Number(initialModel.summary.downloaded || 0);
      const codes = active > 0
        ? allCodes
        : initialModel.retryCodes.length
          ? initialModel.retryCodes
            : needsDownload
              ? allCodes
              : [];
      const initialDownloads = Array.isArray(initial.downloaded_payloads) ? initial.downloaded_payloads : [];
      if (!initial.accounts_401) {
        notify(initialModel.recoveryMessage || '扫描完成，没有发现明确的 401 账号', initialModel.outcome === 'error' ? 'error' : 'info');
        return;
      }
      if (!codes.length) {
        const staged = stageRecoveredPayloads(initialDownloads);
        if (staged) {
          notify(`找回完成并下载 JSON，${staged.accounts} 个账号已放入一键导入区`);
          return;
        }
        notify(initialModel.recoveryMessage || `发现 ${initial.accounts_401} 个 401 账号，但没有可用卡密`, 'error');
        return;
      }

      const {polling, final} = await pollSub2ApiReclaim(initial, codes, {
        excludeOrderNos: sub2apiReclaimOrderNos,
        onResult: setSub2apiReclaimResult,
      });
      setSub2apiReclaimResult(final);
      const staged = polling.completed ? stageRecoveredPayloads(polling.downloads) : null;
      if (staged) {
        notify(`找回完成并下载 JSON，${staged.accounts} 个账号已放入一键导入区`);
      } else {
        const finalModel = normalizeSub2ApiRecoveryResult(final);
        notify(finalModel.recoveryMessage || reclaimPollingFailureMessage(polling), finalModel.retryAvailable ? 'error' : 'info');
      }
    } catch (error) {
      const failed = reclaimErrorResult(error);
      setSub2apiReclaimResult(failed);
      notify(failed.recovery_message, 'error');
    } finally {
      setSub2apiReclaimBusy(false);
    }
  };

  const retrySub2ApiReclaim = async (sourceResult, target = 'direct') => {
    const model = normalizeSub2ApiRecoveryResult(sourceResult);
    if (!model.retryAvailable || !model.retryCodes.length) {
      notify('当前没有可重新找回的项目', 'info');
      return;
    }
    setSub2apiRetryBusy(true);
    const setResult = target === 'automation' ? setSub2apiAutomationRetryResult : setSub2apiReclaimResult;
    try {
      const body = {card_codes: model.retryCodes};
      if (target === 'automation') body.persist_automation = true;
      if (sub2apiReclaimOrderNos.length) body.exclude_order_nos = sub2apiReclaimOrderNos;
      const initial = await request('/sub2api/reclaim-401/retry', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      });
      setResult(initial);
      const {polling, final} = await pollSub2ApiReclaim(initial, model.retryCodes, {
        excludeOrderNos: sub2apiReclaimOrderNos,
        onResult: setResult,
      });
      let completed = final;
      const staged = polling.completed ? stageRecoveredPayloads(polling.downloads) : null;
      if (staged && target === 'automation' && sub2apiAutomation.auto_import) {
        try {
          const imported = await importSub2Api(staged.payload, {
            reclaimOrderNos: staged.orderNos,
            throwOnError: true,
            assignment: 'automation',
          });
          const verification = imported?.import_verification;
          completed = {
            ...completed,
            import_status: verification?.confirmed ? 'confirmed' : 'unconfirmed',
            import_attempted: Boolean(imported),
            imported: Boolean(verification?.confirmed),
            import_result: imported || null,
            import_error: verification?.confirmed ? '' : 'Sub2API 未完全确认导入结果',
          };
        } catch (importError) {
          completed = {
            ...completed,
            import_status: 'failed',
            import_attempted: true,
            imported: false,
            import_error: importError.message,
          };
        }
      }
      setResult(completed);
      const completedModel = normalizeSub2ApiRecoveryResult(completed);
      const importSuffix = completedModel.importStatus === 'failed'
        ? `；${completedModel.importMeta.label}${completedModel.importError ? `：${completedModel.importError}` : ''}`
        : completedModel.importStatus === 'unconfirmed' ? '；自动导入未完全确认' : '';
      notify(staged
        ? `${target === 'automation' && sub2apiAutomation.auto_import ? '重新找回完成' : '重新找回完成'}，${staged.accounts} 个账号已准备就绪${importSuffix}`
        : completedModel.recoveryMessage || reclaimPollingFailureMessage(polling),
      staged && completedModel.importStatus !== 'failed' ? 'info' : completedModel.retryAvailable || completedModel.importStatus === 'failed' ? 'error' : 'info');
      if (target === 'automation') await loadSub2ApiAutomation({quiet: true});
    } catch (error) {
      const failed = reclaimErrorResult(error, sourceResult);
      setResult(failed);
      notify(failed.recovery_message, 'error');
    } finally {
      setSub2apiRetryBusy(false);
    }
  };

  const retrySub2Api401 = () => retrySub2ApiReclaim(sub2apiReclaimResult, 'direct');
  const retrySub2ApiAutomation = () => retrySub2ApiReclaim(sub2apiAutomationRetryResult || sub2apiAutomationState?.last_result, 'automation');
  // 2026-12-22 · 异常账号列表的「一键复活」直接走引擎 revive/one（先续期，失败登录复活）。
  const manualSub2ApiAccountReclaim = async account => {
    if (!account?.id) return notify('该账号缺少远端 ID，无法一键复活', 'error');
    await reviveOne({remote: {id: account.id}, email: account.name || ''}, '');
    await loadSub2ApiOptions({quiet: true});
  };

  const saveSub2ApiAutomation = async () => {
    setSub2apiAutomationBusy(true);
    try {
      const proxyId = sub2apiProxyChoice.startsWith('proxy:') ? Number(sub2apiProxyChoice.slice(6)) : null;
      const result = await request('/sub2api/automation', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          ...sub2apiAutomation,
          proxy_id: proxyId,
          group_ids: sub2apiGroupIds,
          codex_fingerprint_mode: sub2apiCodexFingerprintMode,
        }),
      });
      setSub2apiAutomation(result.settings);
      setSub2apiAutomationState(result.state);
      notify(buildSub2ApiAutomationSaveNotice(result.settings));
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSub2apiAutomationBusy(false);
    }
  };

  // 总开关点击即写入数据库，无需再点「保存策略」，后台守护线程随后按间隔自动执行。
  const toggleSub2ApiAutomationEnabled = async enabled => {
    setSub2apiAutomationBusy(true);
    try {
      const proxyId = sub2apiProxyChoice.startsWith('proxy:') ? Number(sub2apiProxyChoice.slice(6)) : null;
      const autoImportReady = Boolean(proxyId && sub2apiGroupIds.length);
      const autoImport = Boolean(enabled && sub2apiAutomation.auto_import && autoImportReady);
      const result = await request('/sub2api/automation', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          ...sub2apiAutomation,
          enabled,
          auto_import: autoImport,
          proxy_id: proxyId,
          group_ids: sub2apiGroupIds,
          codex_fingerprint_mode: sub2apiCodexFingerprintMode,
        }),
      });
      setSub2apiAutomation(result.settings);
      setSub2apiAutomationState(result.state);
      if (enabled && sub2apiAutomation.auto_import && !autoImportReady) {
        notify('定时自动化已开启，将按间隔自动执行 401 检测与登录复活；自动导入需先配置固定代理和分组，已暂不自动导入');
      } else {
        notify(enabled ? '定时自动化已开启，将按间隔自动执行 401 检测与登录复活' : '定时自动化已关闭');
      }
    } catch (error) {
      notify(error.message, 'error');
    } finally {
      setSub2apiAutomationBusy(false);
    }
  };

  const runSub2ApiAutomation = async () => {
    setSub2apiAutomationBusy(true);
    setSub2apiAutomationRetryResult(null);
    try {
      const result = await request('/sub2api/automation/run', {method: 'POST'});
      setSub2apiAutomationState(result.state || null);
      const summary = result.result || result.state?.last_result;
      if (summary && (summary.revive_summary || ['revived', 'busy'].includes(String(summary.outcome || '')))) {
        notify(summary.recovery_message || '401 自动复活检测已执行', summary.ok === false ? 'error' : 'info');
        return;
      }
      const summaryModel = normalizeSub2ApiRecoveryResult(summary);
      const verification = summary?.import_result?.import_verification;
      if (summaryModel.importStatus === 'failed' || (summaryModel.importStatus === 'unconfirmed' && verification)) {
        notify(`${summaryModel.recoveryMessage}；${summaryModel.importMeta.label}${summaryModel.importError ? `：${summaryModel.importError}` : ''}`, 'error');
      } else if (summaryModel.outcome === 'partial' || summaryModel.outcome === 'unrecoverable' || summaryModel.outcome === 'failed' || summaryModel.outcome === 'error') {
        notify(summaryModel.recoveryMessage, summaryModel.retryAvailable ? 'error' : 'info');
      } else {
        notify(summaryModel.importStatus === 'confirmed' ? '自动找回完成，账号已导入 Sub2API' : summaryModel.recoveryMessage || '401 自动监控已执行');
      }
      if (summaryModel.importStatus === 'confirmed') await loadSub2ApiAccounts({quiet: true});
    } catch (error) {
      notify(error.message, 'error');
      await loadSub2ApiAutomation();
    } finally {
      setSub2apiAutomationBusy(false);
    }
  };

  const buildSub2ApiImportBody = (payloadOverride, reclaimOrderNos = sub2apiReclaimOrderNos, assignment = 'card') => {
    const payload = payloadOverride || sub2apiPayload || reclaimPayload;
    if (!payload) return null;
    const cardAssignment = sub2apiCardAssignment;
    const proxyChoice = assignment === 'automation' ? sub2apiProxyChoice : cardAssignment.proxy_choice;
    const groupIds = assignment === 'automation' ? sub2apiGroupIds : cardAssignment.group_ids;
    const fingerprintMode = assignment === 'automation' ? sub2apiCodexFingerprintMode : cardAssignment.codex_fingerprint_mode;
    const assignExisting = proxyChoice !== 'json' || groupIds.length > 0;
    const proxyId = proxyChoice.startsWith('proxy:') ? Number(proxyChoice.slice(6)) : null;
    return {
      data: payload,
      assign_existing: assignExisting,
      reclaim_order_nos: reclaimOrderNos,
      proxy_id: proxyId,
      group_ids: groupIds,
      codex_fingerprint_mode: fingerprintMode,
      endpoint: '/api/v1/admin/accounts/data',
    };
  };

  const importSub2Api = async (payloadOverride, {reclaimOrderNos = sub2apiReclaimOrderNos, throwOnError = false, bodyOverride = null, assignment = 'card', recordJson = false, beforeSubmit = null} = {}) => {
    if (sub2apiImportLock.current || sub2apiJsonReadPending.current || (recordJson && sub2apiCardBusy)) return null;
    const importBody = bodyOverride || buildSub2ApiImportBody(payloadOverride, reclaimOrderNos, assignment);
    if (!importBody) {
      notify('请先选择账号 JSON 文件或下载找回结果', 'error');
      return null;
    }
    sub2apiImportLock.current = true;
    // A file read started before submission must not replace the submitted draft.
    sub2apiJsonReadVersion.current++;
    setSub2apiBusy(true);
    let historyRow = null;
    let historySettled = false;
    const settleHistory = (result, failureStatus) => {
      if (!historyRow || historySettled) return;
      historySettled = true;
      setJsonImportHistory(rows => rows.map(row => row.id === historyRow.id ? finishJsonImportRecord(row,result,failureStatus) : row));
    };
    try {
      if (recordJson) {
        const source = sub2apiJsonSources.current.get(importBody.data);
        const id = globalThis.crypto?.randomUUID?.() || `json-${Date.now()}-${Math.random().toString(36).slice(2,12)}`;
        historyRow = beginJsonImportRecord({id,source:source?.origin,files:source?.files.length,accounts:importBody.data?.accounts?.length});
        setSub2apiResult(null);
        if (historyRow) setJsonImportHistory(rows => [historyRow,...rows].slice(0,150));
      }
      if (beforeSubmit) await beforeSubmit();
      const result = await request('/sub2api/import', {
        method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(importBody),
      });
      setSub2apiResult(result);
      settleHistory(result);
      const verification = result.import_verification;
      const safeResult = recordJson && result.fingerprint_verification ? {...result, fingerprint_verification: {
        ...result.fingerprint_verification, error: result.fingerprint_verification.error ? '核验未完成，请刷新账号列表确认' : '',
      }} : result;
      notify(buildSub2ApiImportNotice(safeResult));
      if (verification?.confirmed) {
        setSub2apiPayload(null);
        setReclaimPayload(null);
        setSub2apiFileName('');
        setSub2apiReclaimOrderNos([]);
        await Promise.all([loadSub2ApiAccounts({quiet: true}), loadSub2ApiOptions({quiet: true})]);
        return result;
      }
      if (verification) {
        await loadSub2ApiAccounts({quiet: true});
        return result;
      }
      return result;
    } catch (error) {
      settleHistory(null, error.status || 0);
      if (throwOnError) throw error;
      notify(recordJson ? 'JSON 导入未获得完整确认，请查看导入记录并核对账号列表后再操作' : error.message, 'error');
      return null;
    } finally {
      sub2apiImportLock.current = false;
      setSub2apiBusy(false);
    }
  };

  const loadSub2ApiCardHistory = async ({
    status = sub2apiCardHistoryFilterRef.current,
    page = sub2apiCardHistoryPageRef.current,
    pageSize = sub2apiCardHistoryPageSizeRef.current,
    quiet = false,
  } = {}) => {
    const version = ++cardHistoryVersion.current;
    if (!quiet) setSub2apiCardHistoryBusy(true);
    try {
      const params = new URLSearchParams({status, page: String(page), page_size: String(pageSize)});
      const result = await request(`/sub2api/card-import-records?${params}`);
      if (version !== cardHistoryVersion.current) return null;
      setSub2apiCardHistory(result);
      if (Number(result.page) !== sub2apiCardHistoryPageRef.current) {
        setSub2apiCardHistoryPage(Number(result.page) || 1);
      }
      return result;
    } catch (error) {
      if (version !== cardHistoryVersion.current) return null;
      if (!quiet) notify(error.message, 'error');
      return null;
    } finally {
      if (version === cardHistoryVersion.current) setSub2apiCardHistoryBusy(false);
    }
  };

  const createSub2ApiCardHistory = async payload => {
    try {
      const record = await request('/sub2api/card-import-records', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      sub2apiCardHistoryPageRef.current = 1;
      setSub2apiCardHistoryPage(1);
      await loadSub2ApiCardHistory({page: 1, quiet: true});
      return record;
    } catch {
      return null;
    }
  };

  const updateSub2ApiCardHistory = async (recordId, payload) => {
    if (!recordId) return null;
    try {
      const record = await request(`/sub2api/card-import-records/${recordId}`, {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      await loadSub2ApiCardHistory({quiet: true});
      return record;
    } catch {
      return null;
    }
  };

  const normalizedSub2ApiCardCodes = () => [...new Set(sub2apiCardCodes.split(/[\s,，]+/).map(value => value.trim()).filter(Boolean))];

  const copySub2ApiCardCode = async code => {
    try {
      await navigator.clipboard.writeText(String(code));
      notify('卡密已复制到剪贴板');
    } catch {
      notify('无法访问剪贴板，请检查浏览器权限', 'error');
    }
  };

  const deleteSub2ApiCardHistory = async records => {
    const batch = Array.isArray(records);
    const values = batch ? records : [records];
    const recordIds = [...new Set(values
      .map(record => Number(record?.id))
      .filter(recordId => Number.isInteger(recordId) && recordId > 0))];
    if (!recordIds.length) return false;
    const prompt = batch
      ? `确定删除选中的 ${recordIds.length} 条导入记录？删除后不可恢复。`
      : `确定删除导入记录 #${recordIds[0]}？删除后不可恢复。`;
    if (!window.confirm(prompt)) return false;

    const actionKey = batch ? 'batchDelete' : recordIds[0];
    setSub2apiCardHistoryActions(current => ({...current, [actionKey]: 'delete'}));
    try {
      const result = batch
        ? await request('/sub2api/card-import-records/batch-delete', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({ids: recordIds}),
        })
        : await request('/sub2api/card-import-records/delete', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({id: recordIds[0]}),
        });
      await loadSub2ApiCardHistory({quiet: true});
      notify(batch ? `已删除 ${result.deleted_count} 条导入记录` : `导入记录 #${recordIds[0]} 已删除`);
      return true;
    } catch (error) {
      notify(sub2ApiHistoryDeleteErrorMessage(error, batch), 'error');
      await loadSub2ApiCardHistory({quiet: true});
      return false;
    } finally {
      setSub2apiCardHistoryActions(current => ({...current, [actionKey]: null}));
    }
  };

  const retrySub2ApiCardHistory = async record => {
    const recordId = Number(record?.id);
    if (!Number.isInteger(recordId) || recordId < 1 || !record?.retryable) return;
    setSub2apiCardHistoryActions(current => ({...current, [recordId]: 'retry'}));
    try {
      const result = await request(`/sub2api/card-import-records/${recordId}/retry`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: '{}',
      });
      setSub2apiResult(result.result || null);
      notify(result.ok ? `记录 #${recordId} 重新推送成功` : `记录 #${recordId} 重新推送后核验失败`, result.ok ? 'info' : 'error');
      await Promise.all([
        loadSub2ApiCardHistory({quiet: true}),
        result.ok ? loadSub2ApiAccounts({quiet: true}) : Promise.resolve(),
        result.ok ? loadSub2ApiOptions({quiet: true}) : Promise.resolve(),
      ]);
    } catch (error) {
      notify(error.message, 'error');
      await loadSub2ApiCardHistory({quiet: true});
    } finally {
      setSub2apiCardHistoryActions(current => ({...current, [recordId]: null}));
    }
  };

  const runSub2ApiCardImport = async () => {
    const codes = normalizedSub2ApiCardCodes();
    if (!codes.length) return notify('请先输入卡密，每行一个', 'error');
    if (codes.length > 100) return notify('一次最多处理 100 个卡密', 'error');
    if (sub2apiCardMode === 'auto' && !sub2apiConfig.admin_key_set) return notify('自动推送前请先保存 Sub2API 管理员密钥', 'error');

    setSub2apiCardBusy(true);
    const historyRecord = await createSub2ApiCardHistory({mode: sub2apiCardMode, card_codes: codes});
    const recordId = historyRecord?.id || null;
    let staged = null;
    setSub2apiCardFlow({stage: 'verify', cardCount: codes.length, startedAt: new Date().toISOString(), recordId});
    try {
      const savedRedeem = await request('/redeem/config', {
        method: 'PUT',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(redeemConfig),
      });
      setRedeemConfig(savedRedeem);
      const health = await request('/redeem/health-check', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({card_codes: codes}),
      });
      setSub2apiCardFlow(current => ({...current, stage: 'reclaim', health, recordId}));
      await updateSub2ApiCardHistory(recordId, {
        status: 'running',
        stage: 'reclaim',
        verified_count: Number(health.total ?? codes.length),
        message: '卡密核验完成，正在找回账号文件',
      });

      const submitted = await request('/redeem/reclaim', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({card_codes: codes, mode: 'all'}),
      });
      await updateSub2ApiCardHistory(recordId, {
        status: 'running',
        stage: 'poll',
        message: '找回任务已提交，正在轮询账号 JSON（最长 1 分钟）',
      });
      const polling = await pollForReclaimDownloads({
        initialResponse: {result: submitted},
        requestProgress: () => request('/sub2api/reclaim-progress', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({card_codes: codes}),
        }),
        onSnapshot: snapshot => {
          setSub2apiCardFlow(current => ({
            ...current,
            stage: snapshot.completed ? 'download' : 'poll',
            health,
            progress: snapshot.progress,
            downloaded: snapshot.downloadedCount,
            pollAttempts: snapshot.attempts,
            pollElapsedSeconds: Math.min(CARD_RECLAIM_POLL_TIMEOUT_SECONDS, Math.ceil(snapshot.elapsedMs / 1000)),
            pollTimeoutSeconds: CARD_RECLAIM_POLL_TIMEOUT_SECONDS,
          }));
        },
      });

      staged = polling.completed ? stageRecoveredPayloads(polling.downloads) : null;
      if (!staged) {
        const pollingError = new Error(reclaimPollingFailureMessage(polling));
        pollingError.pending = Boolean(polling.timedOut && !polling.terminal);
        throw pollingError;
      }

      if (sub2apiCardMode === 'manual') {
        const retryContext = buildSub2ApiImportBody(staged.payload, staged.orderNos);
        setSub2apiCardFlow(current => ({...current, stage: 'ready', downloaded: staged.files, accounts: staged.accounts, filename: staged.filename, recordId}));
        await updateSub2ApiCardHistory(recordId, {
          status: 'pending',
          stage: 'ready',
          downloaded_files: staged.files,
          account_count: staged.accounts,
          filename: staged.filename,
          message: '核验下载成功，等待手动推送',
          retry_context: retryContext,
        });
        notify(`已核验并下载 ${staged.accounts} 个账号，请确认后手动推送`);
        return;
      }

      const retryContext = buildSub2ApiImportBody(staged.payload, staged.orderNos);
      setSub2apiCardFlow(current => ({...current, stage: 'push', downloaded: staged.files, accounts: staged.accounts, filename: staged.filename, recordId}));
      await updateSub2ApiCardHistory(recordId, {
        status: 'running',
        stage: 'push',
        downloaded_files: staged.files,
        account_count: staged.accounts,
        filename: staged.filename,
        message: '账号文件已下载，正在自动推送',
        retry_context: retryContext,
      });
      const pushed = await importSub2Api(staged.payload, {reclaimOrderNos: staged.orderNos, throwOnError: true, bodyOverride: retryContext});
      if (!pushed) throw new Error('账号 JSON 已下载，但自动推送未完成');
      const confirmed = Boolean(pushed.import_verification?.confirmed);
      setSub2apiCardFlow(current => ({...current, stage: confirmed ? 'done' : 'ready', pushed: confirmed, pushResult: pushed}));
      await updateSub2ApiCardHistory(recordId, cardImportVerificationPatch(pushed));
    } catch (error) {
      const pending = Boolean(error.pending);
      setSub2apiCardFlow(current => ({
        ...current,
        stage: pending ? 'waiting' : 'error',
        error: pending ? '' : error.message,
        notice: pending ? error.message : '',
      }));
      await updateSub2ApiCardHistory(recordId, {
        status: pending ? 'pending' : 'failed',
        stage: pending ? 'waiting' : 'error',
        account_count: Number(staged?.accounts || 0),
        failed_count: pending ? 0 : Number(staged?.accounts || 0),
        message: error.message,
      });
      notify(error.message, pending ? 'info' : 'error');
    } finally {
      setSub2apiCardBusy(false);
    }
  };

  const pushStagedSub2ApiCards = async () => {
    if (!sub2apiPayload || sub2apiJsonSources.current.has(sub2apiPayload)) return notify('当前没有属于卡密批次的待推送 JSON，请在 JSON 推送中核对文件', 'warning');
    if (sub2apiImportLock.current || sub2apiJsonReadPending.current) return;
    const retryContext = buildSub2ApiImportBody(sub2apiPayload, sub2apiReclaimOrderNos);
    let pushed;
    try {
      pushed = await importSub2Api(undefined, {throwOnError: true, bodyOverride: retryContext, beforeSubmit: async () => {
        setSub2apiCardFlow(current => ({...current, stage: 'push', error: ''}));
        await updateSub2ApiCardHistory(sub2apiCardFlow.recordId, {
          status: 'running', stage: 'push', message: '正在手动推送账号文件', retry_context: retryContext,
        });
      }});
      if (!pushed) return;
    } catch (error) {
      setSub2apiCardFlow(current => ({...current, stage: 'error', error: error.message}));
      await updateSub2ApiCardHistory(sub2apiCardFlow.recordId, {
        status: 'failed',
        stage: 'error',
        failed_count: Number(sub2apiCardFlow.accounts || 0),
        message: error.message,
      });
      notify(error.message, 'error');
      return;
    }
    const confirmed = Boolean(pushed.import_verification?.confirmed);
    setSub2apiCardFlow(current => ({...current, stage: confirmed ? 'done' : 'ready', pushed: confirmed, pushResult: pushed}));
    await updateSub2ApiCardHistory(sub2apiCardFlow.recordId, cardImportVerificationPatch(pushed));
  };

  const changeSub2ApiProxy = value => {
    setSub2apiProxyChoice(value);
    if (value === 'json') setSub2apiGroupIds([]);
  };

  const toggleSub2ApiGroup = groupId => {
    setSub2apiGroupIds(current => current.includes(groupId) ? current.filter(id => id !== groupId) : [...current, groupId]);
    if (sub2apiProxyChoice === 'json') setSub2apiProxyChoice('none');
  };

  const changeSub2ApiCardProxy = value => {
    setSub2apiCardAssignment(current => ({...current, proxy_choice: value, group_ids: value === 'json' ? [] : current.group_ids}));
  };

  const changeSub2ApiCardFingerprint = mode => {
    if (!['off', 'device', 'session', 'full'].includes(mode)) return;
    setSub2apiCardAssignment(current => ({...current, codex_fingerprint_mode: mode}));
  };

  const changeSub2ApiCardGroups = value => {
    const groupId = Number(value);
    setSub2apiCardAssignment(current => ({
      ...current,
      proxy_choice: Number.isInteger(groupId) && groupId > 0 && current.proxy_choice === 'json' ? 'none' : current.proxy_choice,
      group_ids: Number.isInteger(groupId) && groupId > 0 ? [groupId] : [],
    }));
  };

  const toggleSub2ApiCardGroup = groupId => {
    setSub2apiCardAssignment(current => ({
      ...current,
      proxy_choice: current.proxy_choice === 'json' ? 'none' : current.proxy_choice,
      group_ids: current.group_ids.includes(groupId) ? current.group_ids.filter(id => id !== groupId) : [...current.group_ids, groupId],
    }));
  };

  const localLowestPrice = useMemo(() => {
    const selectedCategory = selected ? itemCategory(selected) : null;
    const prices = items.filter(item => (!selectedCategory || itemCategory(item) === selectedCategory) && itemStock(item).key !== 'off').map(itemPrice).filter(value => value !== null);
    return prices.length ? Math.min(...prices) : null;
  }, [items, selected]);
  // Keep the quick list mounted under its child. Closing a detail only pops one layer.
  const openProductDetail = id => {
    setSelectedId(id);
    setDetailOpen(true);
  };
  const openDirectProduct = item => window.open(item.latest?.source_url || item.url, '_blank', 'noopener,noreferrer');
  const preloadView = view => {
    if (view !== activeView && canAccessView(view, sessionUser, authMode, accessPolicy)) FEATURE_MODULE_LOADERS[view]?.();
  };
  const switchView = view => {
    if (!canAccessView(view, sessionUser, authMode, accessPolicy)) {
      if (!sessionUser && onLogin) onLogin();
      return;
    }
    FEATURE_MODULE_LOADERS[view]?.();
    if (view !== 'history' && view !== 'shopPrices') marketMemory.current = null;
    setOverviewOpen(false);
    setDetailOpen(false);
    setActiveView(view);
  };
  const openVersionSettings = () => {
    setSettingsTab('version');
    switchView('settings');
  };
  const switchSub2ApiSection = section => {
    // 「一键复活」是 Sub2API 菜单里的跨视图入口，落到独立的复活工作台。
    if (section === 'revive') {
      switchView('reclaim');
      return;
    }
    const nextSection = normalizeSub2ApiSection(section);
    setSub2apiSection(nextSection);
    if (activeView !== 'sub2api') switchView('sub2api');
  };
  const prepareLocalJsonImport = async (files, {signal} = {}) => {
    if (!admin || !canUseSub2Api || signal?.aborted) return false;
    const ready = await loadSub2ApiFiles(files, {origin:'engine',signal});
    if (!ready || signal?.aborted) return false;
    switchSub2ApiSection('cards');
    setJsonHandoffTick(value => value + 1);
    return true;
  };
  useEffect(() => {
    if (!jsonHandoffTick) return;
    if (activeView !== 'sub2api' || sub2apiSection !== 'cards') { setJsonHandoffTick(0); return; }
    const frame = requestAnimationFrame(() => {
      const target = document.getElementById('ds-json');
      target?.scrollIntoView({block:'start',behavior:'auto'});
      target?.focus({preventScroll:true});
      setJsonHandoffTick(0);
    });
    return () => cancelAnimationFrame(frame);
  }, [jsonHandoffTick,activeView,sub2apiSection]);
  const sub2apiSectionMeta = SUB2API_SECTIONS.find(section => section.value === sub2apiSection) || SUB2API_SECTIONS[0];
  const viewMeta = {
    products: {title: '商品总览', description: '聚合监控店铺报价，快速比较最低价、库存与销售状态'},
    monitor: {title: '店铺与商品监控', description: '汇总店铺商品，追踪库存、价格与在售状态'},
    history: {title: '价格记录', description: '查看选中商品的抓取结果与价格变化'},
    shopPrices: {title: '店铺行情', description: '按北京时间取每日已读的最后一笔报价，在售商品等权。较期初只比较首尾日均在售且有报价的商品。历史来自本次打开以来的监控及已查看的单品记录，缺日不补线。关联多店的商品在各店分别统计，总数去重。'},
    orders: {title: '订单查询', description: '自动完成链动小铺验证并查看购买订单'},
    reclaim: {title: '401 找回 · 一键复活', description: '检测 401 / 掉授权账号，优先 Sub2API 续期，失败则用本地登录原地复活'},
    sub2api: {title: `Sub2API · ${sub2apiSectionMeta.label}`, description: sub2apiSectionMeta.description},
    settings: {title: '系统设置', description: '管理基础配置、运行模式与用户账号'},
  }[activeView];
  const resetHistoryFilters = () => setHistoryFilters({query: '', startDate: '', endDate: '', status: 'all', stock: 'all'});
  // Reflect the page request in the same render as its new number, before the fetch effect.
  const changeHistoryPage = page => {
    if (page === historyPage) return;
    setHistoryBusy(true);
    setHistoryPage(page);
  };
  const changeHistoryPageSize = value => {
    if (value === historyPageSize) return;
    setHistoryBusy(true);
    setHistoryPageSize(value);
    setHistoryPage(1);
  };
  const changeProductPageSize = value => {
    setProductPageSize(value);
    setProductPage(1);
  };

  const checkoutProfile = {contact, setContact, saveCheckout, queryPassword, setQueryPassword,
    paymentChannel, setPaymentChannel, couponCode, setCouponCode, checkoutStorageMode, setCheckoutStorageMode};
  const refreshLabel = busy.shopBatchSync ? '逐店同步中' : busy.fetchAll ? '全部刷新中' : singleShopSyncBusy || singleProductSyncBusy ? '单项同步中' : '全部刷新';
  const openOverview = () => { setDetailOpen(false); setOverviewOpen(true); };
  const monitorReady = featureLoadState.monitor.status === 'ready';
  const capture = useMemo(() => activeView === 'monitor' && monitorReady ? monitorSnapshot(items, shops) : null,
    [activeView, monitorReady, items, shops]);
  const cardsView = activeView === 'sub2api' && sub2apiSection === 'cards';
  // Page-owned readings stay inside their existing permission and lazy-load boundaries.
  const localHeading = ['settings', 'orders'].includes(activeView)
    || (['history', 'shopPrices'].includes(activeView) && monitorReady)
    || (activeView === 'reclaim' && featureLoadState.reclaim.status === 'ready')
    || (cardsView && featureLoadState.sub2api.status === 'ready');
  const headerState = featureLoadState[withMonitorTools ? 'monitor' : activeView];
  const showOverview = withMonitorTools || (monitorReady && (['orders','reclaim'].includes(activeView) || cardsView));
  const readingFilter = [!productQuery && !shopFilter && productStatusFilter, !shopQuery && shopStatusFilter === 'enabled' && 'sources'];
  const pickReading = value => {
    const sources = value === 'sources';
    const next = readingFilter.includes(value) ? 'all' : value;
    if (sources) {
      setShopQuery('');
      setShopStatusFilter(next === 'all' ? 'all' : 'enabled');
    } else {
      setProductQuery('');
      setShopFilter(null);
      setProductStatusFilter(next);
      setProductPage(1);
      setCheckedIds([]);
    }
    requestAnimationFrame(() => {
      const panel = (sources ? shopPanel : productPanel).current;
      panel?.focus({preventScroll: true});
      panel?.scrollIntoView({block: 'start', behavior: motionAllowed() ? 'smooth' : 'instant'});
    });
  };
  const playable = !appearance.reduced && appearance.current.motion === 'on' && appearance.current.iconMotion === 'on';
  const renderHeading = signal => <WorkspaceHeading playable={playable} home={() => switchView('products')} subHome={()=>switchSub2ApiSection(DEFAULT_SUB2API_SECTION)}
    view={activeView} section={sub2apiSection} meta={viewMeta} signal={signal}
    overview={showOverview ? openOverview : null} overviewOpen={overviewOpen} ready={monitorReady}
    decoration={appearance.current.decoration} theme={appearance.open} refresh={canManageMonitor && withMonitorTools && !signal?.action && activeView !== 'shopPrices' ? fetchAll : null}
    refreshLabel={refreshLabel} refreshing={shopSyncBusy} locked={monitorBusy.syncLocked || (!items.length && !shops.length)}>
    {capture && <MonitorReadings shops={shops.length} enabled={enabledShops.length} items={items.length}
      {...{monitored, saleCount, changes, failures, shopFailures}} filter={readingFilter} onPick={pickReading}
      samples={capture.samples} onDetail={openProductDetail}/>}
  </WorkspaceHeading>;
  return (
    <div className="app-shell">
      <WatchRail active={activeView === 'reclaim' ? 'sub2api' : activeView} collapsed={appearance.current.rail === 'compact'} onToggle={appearance.toggleRail}
        onIntent={appearance.current.preload === 'intent' ? preloadView : undefined} section={activeView === 'reclaim' ? 'revive' : sub2apiSection} onSection={switchSub2ApiSection}
        onSwitch={view => {
          if (view === 'settings') setSettingsTab('basic');
          if (view === 'sub2api') setSub2apiSection(DEFAULT_SUB2API_SECTION);
          switchView(view);
        }}
        canUseReclaim={canUseReclaim} canUseSub2Api={canUseSub2Api} canMigrate={admin}
        canSettings={canAccessView('settings', sessionUser, authMode, accessPolicy)}
        user={sessionUser} role={sessionUser ? roleLabel(sessionUser) : '自用模式访客'}
        onAuth={sessionUser ? onLogout : onLogin} online={serviceOnline}>
        <VersionMenu request={request} user={sessionUser} onOpenSettings={openVersionSettings} notify={notify}/>
      </WatchRail>

      <main className="workspace" ref={workspace}>
        {activeView !== 'products' && !localHeading && renderHeading(capture ? {
          status: !serviceOnline ? '服务离线' : shopSyncBusy ? '正在同步' : capture.stamp ? '最近抓取' : '等待首次抓取',
          stamp: capture.stamp, offline: !serviceOnline, tone: !serviceOnline ? 'warn' : 'good',
        } : headerState?.status === 'error' ? {status:'读取失败',tone:'warn'} : null)}

        {withMonitorTools && !monitorReady ? (
          <WorkspaceLoad view={activeView} feature={viewMeta.title} state={featureLoadState.monitor} onRetry={() => retryFeature('monitor')}/>
        ) : activeView === 'products' ? (
          <ProductOverviewView playable={playable} decoration={appearance.current.decoration} items={items} shops={shops} stableOrder={stableItemOrder} busy={monitorBusy}
            selectedId={selectedId} onOpenDetail={openProductDetail} onBuy={oneClickBuy} onAdd={addToCart} onDirect={openDirectProduct}
            shoppingList={{cart, lines, line, onChoose:chooseItem, totalCart, estimatedTotal, setQuantity,
              onRemove:id => setCart(current => current.filter(entry => entry.watch_id !== id)),
              profile:checkoutProfile, reviewing:busy.checkout || busy.officialOrder,
              onReview:prepareCheckout,
            }}
            onRefresh={canManageMonitor && !batchVerificationPending ? fetchOne : null} onDrawer={openOverview} drawerOpen={overviewOpen}
            onTheme={appearance.open} onRefreshAll={canManageMonitor ? fetchAll : null}
            refreshLabel={refreshLabel} refreshing={shopSyncBusy}/>
        ) : activeView === 'monitor' ? (
          <AtlasProvider className="atlas-monitor-page ms-studio">
            {canManageMonitor && <form className="watch-composer atlas-monitor-composer" onSubmit={addWatch}>
              <AtlasLead/>
              <div className="composer-title">
                <div className="ms-compose-id"><BellRing size={16}/><h2>添加监控</h2></div>
                <AtlasSegments variant="switch" label="添加监控类型" value={sourceMode} onChange={changeSourceMode}
                  options={[{value:'shop',label:'整店',icon:Store},{value:'item',label:'单商品',icon:Package}]}/>
              </div>
              <div className={`composer-fields ${sourceMode === 'shop' ? 'shop-mode' : ''}`}>
                <label className="url-field"><span>{sourceMode === 'shop' ? '店铺链接' : '商品链接'}</span><div><Link2 size={16}/><input value={url} onChange={event => changeSourceUrl(event.target.value)} placeholder={sourceMode === 'shop' ? '粘贴店铺链接' : '粘贴商品链接'} required spellCheck="false"/></div></label>
                <label><span>备注</span><input value={name} onChange={event => setName(event.target.value)} placeholder="可选"/></label>
                {sourceMode === 'shop' && <CategoryChoice state={shopCategoryState} value={categoryId} onChange={setCategoryId}
                  onRetry={() => setShopCategoryRetry(value => value + 1)}/>}
                {sourceMode === 'shop' && <label><span>商品类型</span>
                  <AtlasSelect label="商品类型" value={goodsType} options={SHOP_GOODS_TYPES} onChange={setGoodsType}/>
                </label>}
                <label><span>监控频率</span>
                  <AtlasSelect label="监控频率" value={intervalSeconds} options={INTERVAL_CHOICES} onChange={setIntervalSeconds}/>
                </label>
                <AtlasCharge type="submit" disabled={batchVerificationPending || busy.add || shopSyncBusy}><Plus size={16}/>{busy.add ? '正在同步' : sourceMode === 'shop' ? '同步店铺' : '开始监控'}</AtlasCharge>
              </div>
            </form>}

            {!!shops.length && <MonitorSources panel={shopPanel} shops={shops} filtered={filteredShops}
              query={shopQuery} onQuery={setShopQuery} status={shopStatusFilter} onStatus={setShopStatusFilter}
              shopFilter={shopFilter} onFilter={value=>{setShopFilter(value);setCheckedIds([]);}}
              Interval={MonitorIntervalSelect} needsVerification={needsBrowserVerification}
              describe={{type:shopGoodsTypeLabel, category:shopCategoryLabel}}
              actions={canManageMonitor ? {
                busy, pending:batchVerificationPending, syncing:shopSyncBusy, interval:shopBatchSyncIntervalSeconds,
                waf:wafShopIds.length, enabled:enabledShops.length, progress:verificationBatch.completed+'/'+verificationBatch.total,
                allChecked:allVisibleShopsChecked, mixed:visibleCheckedShopIds.length > 0 && !allVisibleShopsChecked,
                selected:validCheckedShopIds, toggleOne:toggleShopChecked,
                toggleAll:toggleAllVisibleShops, clear:()=>setCheckedShopIds([]),
                verify:()=>batchVerificationPending ? completeBrowserVerificationBatch() : startBrowserVerificationBatch(),
                completeBrowserVerification, startBrowserVerification, verificationShopId,
                syncAllShops, fetchShop, updateShop, removeShop, removeCheckedShops,
              } : null}>
              {canManageMonitor && shopBatchBusy && <div className="shop-sync-progress" role="status" aria-live="polite"><span className="shop-sync-progress-icon"><RefreshCw size={15} className="spin"/></span><div><strong>{busy.fetchAll ? '正在逐店同步并刷新独立商品' : '正在同步全部店铺'}</strong><small>{enabledShops.length} 个启用店铺将串行处理，相邻店铺至少等待 {shopBatchSyncIntervalSeconds} 秒</small></div><em>间隔 {shopBatchSyncIntervalLabel(shopBatchSyncIntervalSeconds)}</em></div>}
              {canManageMonitor && batchVerificationPending && <div className="shop-verification-banner"><ShieldCheck size={15}/><span>浏览器：{verificationBatch.browser || '自动选择'} · {shopWafProxyLabel(verificationBatch.proxy_mode)}，当前店铺 {verificationBatch.current_shop_id || '--'}；验证通过后自动继续，剩余 {verificationBatch.pending_shop_ids?.length || 0} 个。如频繁弹出验证，建议关闭代理/梯子并稍后再试；请勿频繁返回验证，以免店铺限制或封禁 IP</span><button className="button primary" onClick={completeBrowserVerificationBatch} disabled={shopSyncBusy || busy.verificationBatch}><Check size={14}/>立即检查</button></div>}
            </MonitorSources>}

            <div className="content-layout">
              <section className="monitor-panel atlas-monitor-board" ref={productPanel} tabIndex={-1} aria-label="监控商品目录">
                <AtlasLead/>
                <div className="section-heading">
                  <div className="ms-block-title"><Package size={18}/><h2>{shopFilter ? `${shops.find(shop => shop.id === shopFilter)?.name || '店铺'}商品` : '商品目录'}</h2>
                    <strong>{filteredProductItems.length}</strong><small>WATCH LIST</small>
                  </div>
                  {shopFilter && <button className="clear-filter" onClick={() => { setShopFilter(null); setCheckedIds([]); }}><X size={13}/>全部店铺</button>}
                </div>
                <div className="monitor-filter-bar product-filter-bar">
                  <AtlasSuggest label="搜索监控商品" placeholder="搜索商品、店铺或链接" choices={shopScopedItems.map(item=>item.latest?.title || item.name)} value={productQuery} onChange={setProductQuery}/>
                  <AtlasSelect className="ms-status" label="筛选商品状态" icon={<SlidersHorizontal size={16}/>}
                    value={productStatusFilter} options={PRODUCT_STATES} onChange={setProductStatusFilter}/>
                  <span className="monitor-result-count">{filteredProductItems.length} / {shopScopedItems.length}</span>
                  {(productQuery || productStatusFilter !== 'all') && <IconButton label="清除商品筛选" onClick={() => { setProductQuery(''); setProductStatusFilter('all'); }}><X size={14}/></IconButton>}
                </div>
                 {!!displayedPreorders.length && <div className="preorder-list" aria-label="自动预购任务">{displayedPreorders.map(preorder => <div className={`preorder-row ${preorder.status}`} key={preorder.id}><span className="preorder-icon"><Clock3 size={15}/></span><div className="preorder-copy"><strong>{preorder.title}</strong><small>目标 {preorder.quantity} 件 · 每 {intervalLabel(preorder.interval_seconds)} 检查 · 当前库存 {preorder.stock_label}</small>{preorder.last_error && <small className="negative">{preorder.last_error}</small>}</div><span className={`pill ${preorder.status === 'triggered' ? 'live' : preorder.status === 'error' ? 'error' : 'neutral'}`}>{preorder.status === 'watching' ? '预购监控中' : preorder.status === 'processing' ? '正在创建订单' : preorder.status === 'triggered' ? '支付链接已创建' : '预购失败'}</span>{preorder.payment_url ? <a className="button official preorder-pay-link" href={preorder.payment_url} target="_blank" rel="noreferrer"><ArrowUpRight size={14}/>打开支付链接</a> : preorder.status === 'watching' || preorder.status === 'error' ? <IconButton label="停止自动预购" tone="danger" onClick={() => cancelPreorder(preorder)}><X size={15}/></IconButton> : <span/>}</div>)}</div>}
                <div className="table-head">
                  {canManageMonitor ? <AtlasCheckbox label="全选当前页" checked={allVisibleChecked} disabled={!visibleItems.length}
                    mixed={!allVisibleChecked && visibleCheckedIds.length > 0} onChange={toggleAllVisible}/> : <span/>}
                  {canManageMonitor && visibleCheckedIds.length ? <div className="ms-batch" role="group" aria-label="已选商品操作">
                    <strong role="status">已选 {visibleCheckedIds.length} 项</strong>
                    <button type="button" className="ms-clear" aria-label="取消本页选择"
                      onClick={() => setCheckedIds(current => current.filter(id => !visibleCheckedIds.includes(id)))}><X size={14}/><span>取消选择</span></button>
                    <button type="button" className="ms-preorder" aria-label={busy.preorderRefresh ? '正在同步库存' : '设置预购'}
                      onClick={openPreorder} disabled={batchVerificationPending || shopSyncBusy || busy.preorderRefresh}>
                      <Clock3 size={15}/><span>{busy.preorderRefresh ? '正在同步库存' : '设置预购'}</span>
                    </button>
                    <button type="button" aria-label="复制链接" onClick={() => copyLinks(visibleItems.filter(item => visibleCheckedIds.includes(item.id)))}>
                      <Clipboard size={15}/><span>复制链接</span>
                    </button>
                    <button type="button" className="ms-danger" aria-label={busy.batchDelete ? '正在移除' : '移出本地目录'}
                      onClick={removeChecked} disabled={batchVerificationPending || shopSyncBusy || busy.batchDelete}>
                      <Trash2 size={15}/><span>{busy.batchDelete ? '正在移除' : '移出本地目录'}</span>
                    </button>
                  </div> : <><span>商品</span><span>价格</span><span>库存 / 状态</span><span>监控频率</span><span>操作</span></>}
                </div>
                <div className="product-list">
                  {!visibleItems.length ? <div className="empty-state">
                    <AtlasBlank kind={shopScopedItems.length ? (normalizedProductQuery ? 'search' : 'filter')
                      : shops.length || items.length ? 'catalog' : 'watchlist'} size={176}/>
                    <strong>{shopScopedItems.length ? '没有匹配的商品' : '暂无商品数据'}</strong>
                    <span>{shopScopedItems.length ? '调整搜索词或状态筛选后重试' : '在上方添加店铺或商品链接'}</span>
                  </div> : visibleItems.map(item => (
                    <div className={`product-row ${selectedId === item.id ? 'selected' : ''} ${checkedIds.includes(item.id) ? 'checked' : ''}`} key={item.id} onClick={() => openProductDetail(item.id)}>
                      {canManageMonitor ? <AtlasCheckbox className="checkbox-cell" label={`选择商品：${item.latest?.title || item.name || item.id}`}
                        checked={checkedIds.includes(item.id)} onChange={() => toggleChecked(item.id)}/> : <span className="checkbox-cell" aria-hidden="true"/>}
                      <button type="button" className="product-cell" aria-label={`查看商品详情：${item.latest?.title || item.name || item.url}`}><ProductImage item={item}/><div className="product-copy"><strong>{item.latest?.title || item.name || '等待首次抓取'}</strong><span>{item.shops?.length ? `${item.shops[0].name || item.shops[0].token} · ${item.url}` : item.name && item.latest ? item.name : item.url}</span><small>{compactTime(item.last_attempt?.fetched_at)}</small></div></button>
                      <div className="price-cell"><strong>{money(item.latest?.price)}</strong>{item.price_changed && <span className="change-flag">有变化</span>}</div>
                      <div className="state-cell">
                        <StatusPill item={item}/>
                        {!itemIsUnlisted(item) && <small>{itemStockLabel(item)}</small>}
                        {preorderByWatch.get(item.id)?.status === 'watching' && <small className="preorder-state">自动预购 {preorderByWatch.get(item.id).quantity} 件</small>}
                      </div>
                      <div className="monitor-cell" onClick={event => event.stopPropagation()}>
                        {canManageMonitor ? <>
                          <AtlasSwitch checked={!!itemMonitoringEnabled(item)} label={item.shops?.length ? '由所属店铺统一控制' : item.enabled ? '暂停自动监控' : '开启自动监控'}
                            disabled={batchVerificationPending || shopSyncBusy || busy[`watch-save-${item.id}`] || !!item.shops?.length}
                            onChange={enabled=>updateWatch(item, {enabled})}/>
                          <MonitorIntervalSelect value={item.interval_seconds} label={`修改${item.latest?.title || item.name || '商品'}监控频率`}
                            disabled={batchVerificationPending || shopSyncBusy || busy[`watch-save-${item.id}`] || !!item.shops?.length}
                            onChange={value => updateWatch(item, {interval_seconds: value})}/>
                          <small>{item.shops?.length ? '跟随店铺' : '独立设置'}</small>
                        </> : <small>只读</small>}
                      </div>
                      <div className="row-actions ms-commands" role="group" aria-label="商品操作" onClick={event => event.stopPropagation()}>
                        {canManageMonitor && <IconButton label={item.shops?.length ? '同步所属店铺库存' : '立即抓取'} onClick={() => fetchOne(item.id)} disabled={batchVerificationPending || shopSyncBusy || busy[`fetch-${item.id}`]}><RefreshCw size={15} className={busy[`fetch-${item.id}`] ? 'spin' : ''}/></IconButton>}
                        <IconButton label="加入购买清单" onClick={() => addToCart(item)} disabled={!itemPurchasable(item)}><ShoppingBag size={15}/></IconButton>
                        <IconButton label="按起购量一键购买" tone="buy" onClick={() => oneClickBuy(item)} disabled={!itemPurchasable(item) || busy.checkout || busy.officialOrder}><Zap size={15} className={busy[`buy-${item.id}`] ? 'spin' : ''}/></IconButton>
                        <AtlasMore iconOnly label={`更多商品操作：${item.latest?.title || item.name || item.id}`} items={[
                          {label:'查看详情',icon:<PanelRight/>,onClick:()=>openProductDetail(item.id)},
                          {label:'查看价格记录',icon:<BarChart3/>,onClick:()=>{setSelectedId(item.id);setHistoryPage(1);switchView('history');}},
                          {label:'复制商品链接',icon:<Clipboard/>,onClick:()=>copyLinks([item])},
                          ...(canManageMonitor ? [{label:'删除监控',icon:<Trash2/>,danger:true,disabled:batchVerificationPending || shopSyncBusy,onClick:()=>removeWatch(item)}] : []),
                        ]}/>
                      </div>
                    </div>
                  ))}
                </div>
                <AtlasPagination page={productPage} pageCount={productTotalPages} pageSize={productPageSize} total={filteredProductItems.length} onPageChange={setProductPage} onPageSizeChange={changeProductPageSize}/>

              </section>

              <PurchasePanel items={items} cart={cart} setCart={setCart} totalCart={totalCart} estimatedTotal={estimatedTotal}
                setQuantity={setQuantity} profile={checkoutProfile} prepareCheckout={prepareCheckout} busy={busy}
                lines={lines} line={line} onChoose={chooseItem}/>
            </div>
          </AtlasProvider>
        ) : activeView === 'shopPrices' ? (
          <ShopPrices items={items} shops={shops} online={serviceOnline} request={request} memory={marketMemory}
            observations={marketObservations.current}
            renderHeading={renderHeading} onJournal={id => {
              const all = {query:'', startDate:'', endDate:'', status:'all', stock:'all'};
              setHistoryFilters(all);
              setHistoryRequestFilters(all);
              setHistoryBusy(true);
              setSelectedId(id);
              setHistoryPage(1);
              switchView('history');
            }}/>
        ) : activeView === 'history' ? (
          <PriceJournal renderHeading={signal => renderHeading(marketMemory.current?.back ? {...signal,
            action:{label:'返回店铺行情', onClick:() => switchView('shopPrices')}} : signal)} filtersPending={historyFilters !== historyRequestFilters}
            items={items}
            selectedId={selectedId}
            onSelect={setSelectedId}
            history={historyMeta.scope === 'journal' ? history : []}
            trend={historyMeta.scope === 'journal' ? historyTrend : []}
            meta={historyMeta.scope === 'journal' ? historyMeta : {total:0,stats:{}}}
            filters={historyFilters}
            onFiltersChange={setHistoryFilters}
            onResetFilters={resetHistoryFilters}
            page={historyPage}
            pageSize={historyPageSize}
            onPageChange={changeHistoryPage}
            onPageSizeChange={changeHistoryPageSize}
            busy={historyBusy || (!!selectedId && historyMeta.scope !== 'journal')}
          />
        ) : activeView === 'orders' ? (
            <OrderQueryView renderHeading={renderHeading} request={request} notify={notify} initialKeywords={savedCheckout.contact} checkoutProfile={savedCheckout} onSaveCheckout={async profile => { try { const saved = await persistCheckout(profile); notify(saved.storage_mode === 'browser' ? '购买配置已保存到浏览器缓存' : '购买配置已保存到本机'); } catch (error) { notify(error.message, 'error'); throw error; } }}/>
        ) : activeView === 'settings' ? (
          <SettingsView renderHeading={renderHeading} initialTab={settingsTab} appearance={appearance} request={request} user={sessionUser} mode={authMode} notify={notify} onModeChange={onModeChange} onSystemUpdated={system => setShopBatchSyncIntervalSeconds(normalizeShopBatchSyncInterval(system?.shop_batch_sync_interval_seconds))} onPasswordChanged={onLogout}/>
        ) : activeView === 'reclaim' ? featureLoadState.reclaim.status !== 'ready' ? (
          <WorkspaceLoad view="reclaim" feature="401 找回 · 一键复活" state={featureLoadState.reclaim} onRetry={() => retryFeature('reclaim')}/>
        ) : (
            <ReclaimView request={request} renderHeading={renderHeading} accounts={reviveAccounts} summary={reviveSummary}
              loading={reviveLoading} busy={reviveBusy} result={reviveResult}
              onlyError={reviveOnlyError} onOnlyErrorChange={setReviveOnlyError}
              selected={reviveSelected} onSelectedChange={setReviveSelected}
              onRefresh={() => loadReviveAccounts()} onReviveOne={reviveOne} onReviveBatch={reviveBatch}
              config={sub2apiConfig} canConfigure={canManageMonitor}
              onOpenSettings={() => { setSub2apiSection('config'); switchView('sub2api'); }}/>
        ) : featureLoadState.sub2api.status !== 'ready' ? (
          <WorkspaceLoad view="sub2api" feature="Sub2API" state={featureLoadState.sub2api} onRetry={() => retryFeature('sub2api')}/>
        ) : (
             <Sub2ApiView renderHeading={cardsView ? renderHeading : undefined}
             canUseReclaim={canUseReclaim} canUseImport={canUseSub2Api} canConfigure={canManageMonitor} canMigrate={admin}
             section={sub2apiSection} onSectionChange={switchSub2ApiSection}
            config={sub2apiConfig} setConfig={setSub2apiConfig} adminKey={sub2apiAdminKey} setAdminKey={setSub2apiAdminKey}
            onSaveConnection={saveSub2ApiConnection} connectionLocked={accountActionRunning || savingConnection || !!sub2apiAccountDeleteConfirm}
            redeemConfig={redeemConfig} setRedeemConfig={setRedeemConfig} onSaveRedeem={saveRedeemConfig}
            cardCodes={sub2apiCardCodes} onCardCodes={setSub2apiCardCodes} cardMode={sub2apiCardMode} onCardMode={setSub2apiCardMode}
            cardBusy={sub2apiCardBusy} cardFlow={sub2apiCardFlow} onRunCardImport={runSub2ApiCardImport} onPushCards={pushStagedSub2ApiCards}
            cardHistory={sub2apiCardHistory} cardHistoryFilter={sub2apiCardHistoryFilter} onCardHistoryFilter={value => { setSub2apiCardHistoryPage(1); setSub2apiCardHistoryFilter(value); }}
            cardHistoryPage={sub2apiCardHistoryPage} cardHistoryPageSize={sub2apiCardHistoryPageSize}
            onCardHistoryPage={setSub2apiCardHistoryPage} onCardHistoryPageSize={value => { setSub2apiCardHistoryPage(1); setSub2apiCardHistoryPageSize(value); }}
            cardHistoryBusy={sub2apiCardHistoryBusy} cardHistoryActions={sub2apiCardHistoryActions} onRefreshCardHistory={() => loadSub2ApiCardHistory()}
            onRetryCardHistory={retrySub2ApiCardHistory} onDeleteCardHistory={deleteSub2ApiCardHistory} onCopyCardCode={copySub2ApiCardCode}
            fileName={sub2apiFileName} payload={sub2apiPayload} result={sub2apiResult} busy={sub2apiBusy}
            jsonReading={sub2apiJsonReading} jsonSource={sub2apiJsonSources.current.get(sub2apiPayload)} jsonImportHistory={jsonImportHistory} jsonHistoryStored={jsonHistoryStored}
            onPrepareJsonFiles={prepareLocalJsonImport}
             optionsBusy={sub2apiOptionsBusy} options={sub2apiOptions} proxyChoice={sub2apiProxyChoice} groupIds={sub2apiGroupIds}
             codexFingerprintMode={sub2apiCodexFingerprintMode} onCodexFingerprintMode={setSub2apiCodexFingerprintMode}
             cardProxyChoice={sub2apiCardAssignment.proxy_choice} cardGroupIds={sub2apiCardAssignment.group_ids} cardCodexFingerprintMode={sub2apiCardAssignment.codex_fingerprint_mode}
             onCardProxyChoice={changeSub2ApiCardProxy} onCardCodexFingerprintMode={changeSub2ApiCardFingerprint} onCardGroupsChange={changeSub2ApiCardGroups} onCardToggleGroup={toggleSub2ApiCardGroup}
             reclaimBusy={sub2apiReclaimBusy} reclaimResult={sub2apiReclaimResult} onReclaim401={reclaimSub2Api401} onRetry401={retrySub2Api401} retryBusy={sub2apiRetryBusy}
             automation={sub2apiAutomation} automationState={sub2apiAutomationState} automationRetryResult={sub2apiAutomationRetryResult} automationBusy={sub2apiAutomationBusy}
             onAutomationChange={setSub2apiAutomation} onSaveAutomation={saveSub2ApiAutomation} onToggleAutomation={toggleSub2ApiAutomationEnabled} onRunAutomation={runSub2ApiAutomation} onRetryAutomation={retrySub2ApiAutomation}
             onOpenRevive={() => switchView('reclaim')}
            onSave={saveSub2ApiConfig} onTest={testSub2Api} onLoadOptions={() => loadSub2ApiOptions()} onProxyChoice={changeSub2ApiProxy}
            onToggleGroup={toggleSub2ApiGroup} onFile={parseSub2ApiFile} onFiles={loadSub2ApiFiles} onImport={() => importSub2Api(undefined, {recordJson:true})}
            accountsData={sub2apiAccounts} accountFilters={sub2apiAccountFilters} onAccountFiltersChange={setSub2apiAccountFilters}
            accountBusy={sub2apiAccountBusy} accountError={sub2apiAccountError} accountActions={sub2apiAccountActions} testedAccounts={sub2apiTestedAccounts} accountRefresh={sub2apiAccountRefresh}
            onLoadAccounts={loadSub2ApiAccounts} onRefreshAllAccounts={refreshAllSub2ApiAccounts} onTestAccount={testSub2ApiAccount} onDeleteAccount={deleteSub2ApiAccount} onCopyAccountName={copySub2ApiAccountName}             onManualReclaim={manualSub2ApiAccountReclaim}
            request={request}
            notify={notify}
            />
        )}
        <TidemarkKeel />
      </main>

      <QuickOverviewDrawer id="product-overview-drawer" online={serviceOnline} open={overviewOpen} covered={detailOpen} items={items} shops={shops} stableOrder={stableItemOrder} busy={monitorBusy} selectedId={selectedId} shopFilter={shopFilter} onClose={() => setOverviewOpen(false)} onOpenDetail={openProductDetail} onBuy={oneClickBuy} onAdd={addToCart} onDirect={openDirectProduct} onRefresh={canManageMonitor && !batchVerificationPending ? fetchOne : null} onShopFilter={value => { setShopFilter(value); setCheckedIds([]); }}/>
      <ProductDetailDrawer open={detailOpen} fromOverview={overviewOpen} item={selected}
        inCart={cart.some(entry => entry.watch_id === selectedId)} history={history} trend={historyTrend} historyTotal={historyMeta.total} lowestPrice={localLowestPrice} historyBusy={historyBusy || historyMeta.scope !== 'detail' || historyMeta.watchId !== selected?.id} busy={monitorBusy} onClose={() => setDetailOpen(false)} onBuy={oneClickBuy} onAdd={addToCart} onRefresh={canManageMonitor && !batchVerificationPending ? fetchOne : null} onDirect={openDirectProduct}/>
      {appearance.editing && <ThemeStudio appearance={appearance}/>}

       {preorderDraft && <PreorderDialog draft={preorderDraft} checkoutReady={!!savedCheckout.contact}
         channelId={savedCheckout.channel_id} saving={!!busy.preorder} onDraftChange={setPreorderDraft}
         onQuantityChange={updatePreorderQuantity} onClose={() => setPreorderDraft(null)} onSave={savePreorders}/>}
      {checkoutPrompt && <div className="modal-backdrop" onMouseDown={event => event.target === event.currentTarget && !busy.checkoutSaving && setCheckoutPrompt(null)}><div className="checkout-modal" role="dialog" aria-modal="true" aria-label="完善购买配置"><div className="modal-head"><div><span>CHECKOUT PROFILE</span><h2>完善购买配置</h2></div><IconButton label="关闭" disabled={busy.checkoutSaving} onClick={() => setCheckoutPrompt(null)}><X size={17}/></IconButton></div><div className="modal-notice"><ShieldCheck size={18}/><p>购买前需要联系方式{checkoutPrompt.requiresPassword ? '和安全密码' : ''}，支付渠道与优惠券可按商品支持情况使用。</p></div><div className="purchase-form"><label><span>联系方式</span><input value={contact.contact} onChange={event => setContact({...contact, contact: event.target.value})} placeholder="邮箱、手机号或其他联系方式" autoComplete="email"/></label>{checkoutPrompt.requiresPassword && <label><span>安全密码</span><input type="password" value={queryPassword} onChange={event => setQueryPassword(event.target.value)} placeholder="用于查询订单详情" autoComplete="off"/></label>}<label><span>支付渠道</span><AtlasSelect label="支付渠道" value={Number(paymentChannel)} options={channelOptions(paymentChannel)} onChange={setPaymentChannel}/></label><label><span>优惠券 <small>可选</small></span><input value={couponCode} onChange={event => setCouponCode(event.target.value)} placeholder="输入优惠券码" autoComplete="off"/></label><label><span>配置保存位置</span><AtlasSelect label="配置保存位置" value={checkoutStorageMode} options={CHECKOUT_STORAGE} onChange={setCheckoutStorageMode}/></label></div><div className="modal-foot"><span><ShieldCheck size={14}/>保存后会用于后续购买和订单查询</span><div className="modal-foot-actions"><button className="button secondary" disabled={busy.checkoutSaving} onClick={() => setCheckoutPrompt(null)}>取消</button><button className="button official" disabled={busy.checkoutSaving} onClick={submitCheckoutPrompt}><Save size={15}/>保存并核对</button></div></div></div></div>}
      {review && <CheckoutReview review={review} placing={!!busy.officialOrder}
        onCancel={() => { if (!checkoutLock.current) setReview(null); }} onConfirm={createOfficialOrder}/>}
      {sub2apiAccountDeleteConfirm && <AtlasConfirm open title="确认删除远端账号？"
        description={`将从当前连接的 Sub2API 删除账号“${sub2apiAccountDeleteConfirm.name}”（ID：${sub2apiAccountDeleteConfirm.id}）。此操作无法撤销，不会删除本地账号仓库中的账号。`}
        confirmText="确认删除" onCancel={() => setSub2apiAccountDeleteConfirm(null)} onConfirm={confirmSub2ApiAccountDelete}/>}
      {shopDeleteConfirm && <AtlasConfirm open title="确认删除店铺监控？"
        description={shopDeleteConfirm.kind === 'single'
          ? `将删除店铺“${shopDeleteConfirm.shop?.name || shopDeleteConfirm.shop?.token || '未命名店铺'}”的监控。该店铺独占的商品和价格记录也会删除，共享商品会保留。`
          : `将删除 ${shopDeleteConfirm.ids.length} 个店铺监控。独占的商品和价格记录也会删除，共享商品会保留。`}
        confirmText="确认删除" onCancel={() => setShopDeleteConfirm(null)} onConfirm={confirmShopDelete}/>}
      {toast && <div className="toast-layer" popover="manual" ref={toastLayer}><div className={`toast ${toast.type} ${toast.sections?.length ? 'detailed' : ''}`} role={toast.type === 'error' ? 'alert' : 'status'} aria-live={toast.type === 'error' ? undefined : 'polite'} aria-atomic="true" key={toast.id}>
        <span className="toast-icon" aria-hidden="true">{toast.type === 'error' ? <AlertCircle size={18}/> : toast.type === 'warning' ? <TriangleAlert size={18}/> : toast.type === 'info' ? <BellRing size={18}/> : <Check size={18}/>}</span>
        <div className="toast-copy">
          <strong>{toast.title || (toast.type === 'error' ? '操作未完成' : toast.type === 'warning' ? '操作需要确认' : toast.type === 'success' ? '操作成功' : '操作提示')}</strong>
          {toast.message && <p>{toast.message}</p>}
          {toast.sections?.length > 0 && <div className="toast-sections">{toast.sections.map(section => <section key={section.title}>
            <div className="toast-section-head"><span>{section.title}</span>{section.badge && <em>{section.badge}</em>}</div>
            <div className="toast-metrics">{section.metrics.map(item => <div className={item.tone || ''} key={item.label}><span>{item.label}</span><strong>{item.value}</strong></div>)}</div>
            {section.detail && <p className="toast-section-detail">{section.detail}</p>}
          </section>)}</div>}
        </div>
        <button className="toast-close" type="button" onClick={dismissToast} aria-label="关闭提示" title="关闭提示"><X size={15}/></button>
        <span className="toast-progress" aria-hidden="true" style={{animationDuration: `${toast.duration}ms`}}/>
      </div></div>}
    </div>
  );
}

function PurchasePanel({items, cart, lines, line, onChoose, setCart, totalCart, estimatedTotal, setQuantity, profile, prepareCheckout, busy}) {
  const [clearOpen,setClearOpen] = useState(false);
  const requiresPassword = !!line?.item?.latest?.query_password_required;
  return (
    <aside className="purchase-panel" aria-label="购买清单">
      <AtlasLead/>
      <AtlasConfirm compact open={clearOpen} title="清空购买清单？" description={`仅移除清单中的 ${totalCart} 件商品，不会删除监控或订单。`}
        confirmText="清空清单" onCancel={()=>setClearOpen(false)} onConfirm={()=>{setCart([]);setClearOpen(false);}}/>
      <div className="purchase-head">
        <div><span>PURCHASE LIST</span><h2>购买清单</h2></div>
        {!!cart.length && <button type="button" className="at-link" onClick={()=>setClearOpen(true)}><Trash2 size={14}/>清空</button>}
        <span className="cart-count">{totalCart}</span>
      </div>
      <PurchaseItems items={items} cart={cart} setCart={setCart} setQuantity={setQuantity}/>
      <PurchaseTarget lines={lines} line={line} onChange={onChoose}/>
      <PurchaseFields profile={profile} requiresPassword={requiresPassword}/>
      <div className="purchase-summary">
        <div><span>商品数量</span><strong>{totalCart}</strong></div>
        <div><span>预计合计</span><strong>{money(estimatedTotal)}</strong></div>
      </div>
      {line && !line.valid && <p role="status">请先检查库存、报价和起购数量</p>}
      <AtlasCharge className="checkout" onClick={event => prepareCheckout(line, event.currentTarget)}
        disabled={!line?.valid || busy.officialOrder} loading={busy.checkout}>
        <ShieldCheck size={17}/>{busy.checkout ? '正在核对' : lines.length > 1 && line?.valid ? `核对 · ${money(line.price * line.quantity)}` : '核对订单'}
      </AtlasCharge>
    </aside>
  );
}

function App() {
  useEffect(armTaskSounds, []);
  const [installStatus, setInstallStatus] = useState(null);
  const [auth, setAuth] = useState({status: 'loading', mode: AUTH_MODES.SELF_USE, user: null, token: ''});
  const [bootError, setBootError] = useState('');
  const [loginOpen, setLoginOpen] = useState(false);
  useBootAppearance(auth.status);

  const clearSession = useMemo(() => () => {
    setApiAuthToken('');
    window.localStorage.removeItem(AUTH_TOKEN_KEY);
    setAuth(current => ({
      status: requiresLogin({...installStatus, mode: current.mode}) ? 'anonymous' : 'guest',
      mode: current.mode,
      user: null,
      token: '',
    }));
  }, [installStatus]);

  const applySession = payload => {
    const token = String(payload?.token || '').trim();
    const normalized = normalizeSession({
      ...payload,
      authenticated: payload?.authenticated !== undefined ? payload.authenticated : Boolean(token || payload?.user),
    });
    if (!normalized.user) {
      clearSession();
      return;
    }
    const effectiveToken = token || String(window.localStorage.getItem(AUTH_TOKEN_KEY) || '').trim();
    setApiAuthToken(effectiveToken);
    if (effectiveToken) window.localStorage.setItem(AUTH_TOKEN_KEY, effectiveToken);
    const nextMode = normalizeMode(payload?.mode || installStatus?.mode || auth.mode);
    setAuth({status: 'authenticated', mode: nextMode, user: normalized.user, token: effectiveToken});
    const registration = payload?.allow_registration ?? payload?.installation?.allow_registration;
    setInstallStatus(current => current ? {
      ...current,
      configured: true,
      needs_setup: false,
      mode: nextMode,
      ...(registration !== undefined ? {allow_registration: Boolean(registration)} : {}),
    } : current);
    setLoginOpen(false);
  };

  useEffect(() => {
    const handleExpired = () => {
      clearSession();
      setLoginOpen(requiresLogin({...installStatus, mode: auth.mode}));
    };
    window.addEventListener('ldxp-auth-expired', handleExpired);
    return () => window.removeEventListener('ldxp-auth-expired', handleExpired);
  }, [auth.mode, clearSession, installStatus]);

  useEffect(() => {
    let cancelled = false;
    const bootstrap = async () => {
      setBootError('');
      let status;
      try {
        status = normalizeInstallStatus(await request('/install/status', {}, {auth: false}));
      } catch (error) {
        // Keep existing self-use installations usable while an older backend is running.
        if (error.status === 404) {
          status = normalizeInstallStatus({configured: true, mode: AUTH_MODES.SELF_USE, needs_setup: false});
        } else {
          if (!cancelled) {
            setBootError(error.message || '无法读取安装状态');
            setAuth(current => ({...current, status: 'error'}));
          }
          return;
        }
      }
      if (cancelled) return;
      setInstallStatus(status);
      if (status.needs_setup || !status.configured) {
        setAuth({status: 'setup', mode: status.mode, user: null, token: ''});
        return;
      }

      const storedToken = String(window.localStorage.getItem(AUTH_TOKEN_KEY) || '').trim();
      if (storedToken) setApiAuthToken(storedToken);
      try {
        // Always probe /auth/me so an HttpOnly cookie can restore a session
        // even after the optional local Bearer token has been removed.
        const me = await request('/auth/me', {}, {auth: Boolean(storedToken)});
        if (!cancelled && me?.authenticated && me?.user) {
          applySession({...me, token: storedToken, mode: me.mode || status.mode});
          return;
        }
      } catch {
        // Expired or unavailable sessions fall through to the login gate.
      }
      if (storedToken) {
        setApiAuthToken('');
        window.localStorage.removeItem(AUTH_TOKEN_KEY);
      }
      if (!cancelled) setAuth({status: requiresLogin(status) ? 'anonymous' : 'guest', mode: status.mode, user: null, token: ''});
    };
    bootstrap();
    return () => { cancelled = true; };
    // Bootstrap intentionally runs once; session changes use applySession/clearSession.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const completeInstall = result => {
    const nextMode = normalizeMode(result?.mode || installStatus?.mode);
    const registration = result?.allow_registration ?? result?.installation?.allow_registration;
    const policy = {
      mode: nextMode,
      auth_required: result?.auth_required ?? result?.installation?.auth_required,
      force_login: result?.force_login ?? result?.installation?.force_login,
      allow_user_reclaim: result?.allow_user_reclaim ?? result?.installation?.allow_user_reclaim,
      allow_user_sub2api_import: result?.allow_user_sub2api_import ?? result?.installation?.allow_user_sub2api_import,
    };
    setInstallStatus(current => ({
      ...(current || {}),
      configured: true,
      needs_setup: false,
      mode: nextMode,
      allow_registration: Boolean(registration),
      ...Object.fromEntries(Object.entries(policy).filter(([, value]) => value !== undefined)),
    }));
    if (result?.token || result?.user) applySession({...result, mode: nextMode});
    else setAuth({status: requiresLogin(policy) ? 'anonymous' : 'guest', mode: nextMode, user: null, token: ''});
  };

  const logout = async () => {
    try {
      await request('/auth/logout', {method: 'POST'});
    } catch {
      // Local session cleanup remains authoritative if the server is unavailable.
    }
    clearSession();
  };

  const handleModeChange = nextMode => {
    const patch = nextMode && typeof nextMode === 'object' ? nextMode : {mode: nextMode};
    const normalizedMode = normalizeMode(patch.mode);
    const policy = {...patch, mode: normalizedMode};
    setInstallStatus(current => current ? {...current, ...policy, mode: normalizedMode, auth_required: patch.auth_required ?? requiresLogin(policy)} : current);
    setAuth(current => ({
      ...current,
      mode: normalizedMode,
      status: current.user || !requiresLogin(policy) ? (current.user ? 'authenticated' : 'guest') : 'anonymous',
    }));
  };

  if (auth.status === 'loading') return <div className="auth-boot-state" role="status"><Wrench size={20} className="spin"/><span>正在检查安装状态</span></div>;
  if (auth.status === 'error') return <div className="auth-boot-state error" role="alert">
    <AtlasBlank kind="server-error" size={168}/>
    <strong>无法连接服务</strong><span>{bootError || '请确认后端服务正在运行'}</span>
    <button className="button secondary" type="button" onClick={() => window.location.reload()}><RefreshCw size={15}/>重新加载</button>
  </div>;
  if (auth.status === 'setup') return <InstallWizard request={request} onComplete={completeInstall}/>;
  if (auth.status === 'anonymous') return <LoginView request={request} mode={auth.mode} allowRegistration={Boolean(installStatus?.allow_registration)} onAuthenticated={applySession} onGuest={auth.mode === AUTH_MODES.SELF_USE ? () => setAuth(current => ({...current, status: 'guest'})) : undefined}/>;

  return <>
    <WorkspaceApp sessionUser={auth.user} authMode={auth.mode} accessPolicy={installStatus || {}} onLogout={logout} onLogin={() => setLoginOpen(true)} onModeChange={handleModeChange}/>
    {loginOpen && <div className="auth-modal-host"><LoginView request={request} mode={auth.mode} allowRegistration={Boolean(installStatus?.allow_registration)} onAuthenticated={applySession} onBack={() => setLoginOpen(false)} onGuest={() => setLoginOpen(false)}/></div>}
  </>;
}

const rootElement = document.getElementById('root');
const root = import.meta.hot?.data.root || createRoot(rootElement);
if (import.meta.hot) import.meta.hot.data.root = root;
root.render(<App/>);
