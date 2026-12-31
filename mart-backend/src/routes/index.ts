import { Router, type RequestHandler } from 'express';
import multer from 'multer';
import { authenticate, requireSuperAdmin, requireRole, requireStoreAccess, authenticateCustomer, authenticateCustomerIfPresent } from '../middleware';
import * as ctrl from '../controllers';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const catalogImportUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 5000, parts: 5005, fields: 10 },
});
const limitCatalogImportPayload: RequestHandler = (req, res, next) => {
  const files = req.files as Record<string, Express.Multer.File[]> | undefined;
  const totalBytes = Object.values(files || {}).flat().reduce((sum, file) => sum + (file.size || file.buffer?.length || 0), 0);
  if (totalBytes > 150 * 1024 * 1024) {
    res.status(413).json({ success: false, error: 'Catalogue upload is too large. Keep the total image payload under 150 MB.' });
    return;
  }
  next();
};

// The import buffers every image in memory, so let only one run at a time.
let catalogImportInFlight = 0;
const limitConcurrentCatalogImports: RequestHandler = (_req, res, next) => {
  if (catalogImportInFlight >= 1) {
    res.status(429).json({ success: false, error: 'A catalogue import is already running. Try again when it finishes.' });
    return;
  }
  catalogImportInFlight += 1;
  let released = false;
  const release = () => {
    if (released) return;
    released = true;
    catalogImportInFlight -= 1;
  };
  res.on('finish', release);
  res.on('close', release);
  next();
};

// ── Health ────────────────────────────────────────────────────────────────────
router.get('/health', (_req, res) => res.json({ status: 'ok', service: 'gokez-mart-api' }));

// ── Customer auth ─────────────────────────────────────────────────────────────
router.post('/auth/send-otp',    ctrl.customerSendOtp);
router.post('/auth/verify-otp',  ctrl.customerVerifyOtp);
router.get('/auth/me',           authenticateCustomer, ctrl.customerGetMe);
router.put('/auth/profile',      authenticateCustomer, ctrl.customerUpdateProfile);
router.get('/auth/orders',       authenticateCustomer, ctrl.customerGetOrders);
router.put("/auth/orders/:id/cancel", authenticateCustomer, ctrl.customerCancelOrder);
router.post('/auth/orders/:id/cancellation-request', authenticateCustomer, ctrl.customerRequestCancellation);
router.get('/auth/addresses',           authenticateCustomer, ctrl.customerGetAddresses);
router.post('/auth/addresses',          authenticateCustomer, ctrl.customerAddAddress);
router.put('/auth/addresses/:id',       authenticateCustomer, ctrl.customerUpdateAddress);
router.delete('/auth/addresses/:id',    authenticateCustomer, ctrl.customerDeleteAddress);
router.put('/auth/addresses/:id/default', authenticateCustomer, ctrl.customerSetDefaultAddress);
// ── Public ────────────────────────────────────────────────────────────────────
router.post('/recommendations',    authenticateCustomerIfPresent, ctrl.getRecommendations);
router.get('/stores',              ctrl.getStores);
router.get('/zones',               ctrl.getZones);
router.get('/categories',          ctrl.getCategories);
router.get('/subcategories',       ctrl.getSubcategories);   // ?categoryId=
router.get('/products',            ctrl.getProducts);        // ?storeId=
router.get('/products/:id',        ctrl.getProduct);         // ?storeId=
router.get('/settings/public',     ctrl.getPublicSettings);  // ?storeId=
router.get('/catalog/stamp',       ctrl.getCatalogStamp);    // ?storeId=
router.get('/catalog/events',      ctrl.catalogStream);       // ?storeId=&zoneId=
router.post('/geocode/reverse',    ctrl.reverseGeocode);
router.post('/orders',             authenticateCustomerIfPresent, ctrl.placeOrder);
router.post('/guest-details',      ctrl.saveGuestDetails);

// ── Referral & Earn (customer) ───────────────────────────────────────────────
router.get('/referrals/me',               authenticateCustomer, ctrl.referralGetMe);
router.post('/referrals/validate',        authenticateCustomerIfPresent, ctrl.referralValidate);
router.post('/referrals/claim',           authenticateCustomer, ctrl.referralClaim);
router.get('/referrals/credits',          authenticateCustomer, ctrl.referralGetCredits);
router.post('/referrals/credits/reserve', authenticateCustomer, ctrl.referralReserveCredit);
router.post('/referrals/credits/:id/release', authenticateCustomer, ctrl.referralReleaseCredit);
router.get('/orders/track',         authenticateCustomer, ctrl.trackOrder);
router.get('/orders/track/tokens',  ctrl.trackGuestOrdersByTokens);
router.post('/orders/track/:id/cancel', ctrl.guestCancelOrder);
router.post('/orders/track/:id/cancellation-request', ctrl.guestRequestCancellation);
router.get('/promotions/:id/click', ctrl.redirectPromotionClick);

// ── Admin auth ────────────────────────────────────────────────────────────────
router.post('/admin/login',            ctrl.adminLogin);
router.post('/admin/logout',           authenticate, ctrl.adminLogout);
router.post('/admin/session/refresh',  authenticate, ctrl.adminRefreshSession);
router.get('/admin/me',                authenticate, ctrl.adminGetMe);
router.put('/admin/profile',           authenticate, ctrl.adminUpdateProfile);
router.put('/admin/change-password',   authenticate, ctrl.adminChangePassword);

// ── Admin stores (super_admin only) ──────────────────────────────────────────
router.get('/admin/stores',                    authenticate, ctrl.adminGetStores);
router.post('/admin/stores',                   authenticate, requireSuperAdmin, ctrl.adminCreateStore);
router.put('/admin/stores/:id',                authenticate, requireSuperAdmin, ctrl.adminUpdateStore);
router.put('/admin/stores/:id/settings',       authenticate, ctrl.adminUpdateStoreSettings);
router.get('/admin/store-subscriptions',       authenticate, requireSuperAdmin, ctrl.adminGetStoreSubscriptions);
router.put('/admin/stores/:id/subscription',   authenticate, requireSuperAdmin, ctrl.adminUpdateStoreSubscription);

// ── Store applications (public apply + super_admin manage) ───────────────────
router.post('/store-applications',             ctrl.submitStoreApplication);
router.get('/admin/store-applications',        authenticate, requireSuperAdmin, ctrl.adminGetStoreApplications);
router.put('/admin/store-applications/:id',    authenticate, requireSuperAdmin, ctrl.adminUpdateStoreApplication);

// ── Admin zones ───────────────────────────────────────────────────────────────
router.get('/admin/zones',         authenticate, ctrl.adminGetZones);
router.post('/admin/zones',        authenticate, ctrl.adminCreateZone);
router.put('/admin/zones/:id',     authenticate, ctrl.adminUpdateZone);
router.delete('/admin/zones/:id',  authenticate, ctrl.adminDeleteZone);
router.post('/admin/zones/:id/stores',     authenticate, requireSuperAdmin, ctrl.adminZoneTagStores);
router.put('/admin/zones/:id/primary',     authenticate, requireSuperAdmin, ctrl.adminZoneSetPrimary);
router.get('/admin/zones/:id/settings',    authenticate, ctrl.adminGetZoneSettings);
router.put('/admin/zones/:id/settings',    authenticate, requireSuperAdmin, ctrl.adminUpdateZoneSettings);

// ── Admin products ────────────────────────────────────────────────────────────
router.get('/admin/products',          authenticate, ctrl.adminGetProducts);     // ?storeId=
router.post('/admin/products',         authenticate, ctrl.adminCreateProduct);
router.get('/admin/products/:id/components', authenticate, ctrl.adminGetProductBundleComponents);
router.put('/admin/products/:id',      authenticate, ctrl.adminUpdateProduct);
router.delete('/admin/products/:id',   authenticate, ctrl.adminDeleteProduct);

// ── Master catalog (super_admin manages, all roles browse) ────────────────────
router.get('/admin/catalog',             authenticate, ctrl.adminGetCatalog);
router.post('/admin/catalog',            authenticate, requireSuperAdmin, ctrl.adminCreateCatalogProduct);
router.post('/admin/catalog/import',     authenticate, requireSuperAdmin, limitConcurrentCatalogImports, catalogImportUpload.fields([{ name: 'file', maxCount: 1 }, { name: 'images', maxCount: 5000 }]), limitCatalogImportPayload, ctrl.adminImportCatalog);
router.get('/admin/catalog/source-map',  authenticate, requireSuperAdmin, ctrl.adminGetCatalogSourceMap);
router.post('/admin/catalog/source-map/allocate', authenticate, requireSuperAdmin, ctrl.adminAllocateCatalogSourceCode);
router.get('/admin/catalog/source-mappings', authenticate, requireSuperAdmin, ctrl.adminGetCatalogSourceMappings);
router.get('/admin/catalog/duplicates',  authenticate, requireSuperAdmin, ctrl.adminGetCatalogDuplicates);
router.post('/admin/catalog/review',     authenticate, requireSuperAdmin, ctrl.adminUpdateCatalogReview);
router.put('/admin/catalog/:id',         authenticate, requireSuperAdmin, ctrl.adminUpdateCatalogProduct);
router.delete('/admin/catalog/:id',      authenticate, requireSuperAdmin, ctrl.adminDeleteCatalogProduct);
router.post('/admin/products/bulk-from-catalog', authenticate, ctrl.adminBulkAddFromCatalog);
// ── Admin categories ──────────────────────────────────────────────────────────
router.get('/admin/categories',        authenticate, ctrl.adminGetCategories);
router.post('/admin/categories',       authenticate, requireSuperAdmin, ctrl.adminCreateCategory);
router.put('/admin/categories/:id',    authenticate, requireSuperAdmin, ctrl.adminUpdateCategory);
router.delete('/admin/categories/:id', authenticate, requireSuperAdmin, ctrl.adminDeleteCategory);
router.get('/admin/subcategories',     authenticate, requireSuperAdmin, ctrl.adminGetSubcategories);
router.post('/admin/subcategories',    authenticate, requireSuperAdmin, ctrl.adminCreateSubcategory);
router.put('/admin/subcategories/:id', authenticate, requireSuperAdmin, ctrl.adminUpdateSubcategory);
router.delete('/admin/subcategories/:id', authenticate, requireSuperAdmin, ctrl.adminDeleteSubcategory);

// ── Admin user management (super_admin only) ─────────────────────────────────
router.get('/admin/users',        authenticate, requireSuperAdmin, ctrl.adminGetUsers);
router.post('/admin/users',       authenticate, requireSuperAdmin, ctrl.adminCreateUser);
router.put('/admin/users/:id',    authenticate, requireSuperAdmin, ctrl.adminUpdateUser);
router.delete('/admin/users/:id', authenticate, requireSuperAdmin, ctrl.adminDeleteUser);

// ── Admin orders ──────────────────────────────────────────────────────────────
router.get('/admin/orders',            authenticate, ctrl.adminGetOrders);       // ?storeId=
router.get('/admin/orders/restore/lookup', authenticate, requireSuperAdmin, ctrl.adminLookupRestorableOrder); // ?phone=
router.post('/admin/orders/restore',       authenticate, requireSuperAdmin, ctrl.adminRestoreOrder);
router.get('/admin/analytics/summary', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminGetAnalyticsSummary); // ?range=&from=&to=&storeId=
router.get('/admin/analytics/customers', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminGetCustomerAggregates); // ?range=&from=&to=&storeId=&top=
router.get('/admin/analytics/top-products', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminGetTopSellingProducts); // ?range=5d|10d|30d|all&storeId=
router.get('/admin/analytics/order-insights', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminGetOrderInsights); // ?range=&from=&to=&limit=&offset=
router.get('/admin/analytics/product-leaders', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminGetProductLeaders); // ?range=&from=&to=&category=&limit=
router.get('/admin/daily-sales',          authenticate, ctrl.adminGetDailySales);         // ?mode=today|yesterday|month|all|custom&from=&to=&storeId=
router.get('/admin/daily-sales/day',      authenticate, ctrl.adminGetDailySalesDay);     // ?date=&storeId=
router.get('/admin/daily-sales/entries',  authenticate, ctrl.adminListOfflineSales);     // ?date=&storeId= (POS HUB_POS rows)
router.get('/admin/events',              authenticate, ctrl.adminOrderStream);       // SSE live order stream
router.put('/admin/orders/:id/status', authenticate, ctrl.adminUpdateOrderStatus);
router.put('/admin/orders/:id/cancellation-request/decline', authenticate, ctrl.adminDeclineCancellationRequest);
router.put('/admin/orders/:id/items', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminAdjustOrderItems);
router.put('/admin/orders/:id/fulfilments/:storeId', authenticate, ctrl.adminUpdateOrderFulfilment);
router.put('/admin/orders/:id/reschedule', authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminRescheduleOrder);
router.put('/admin/orders/:id/confirm-next-open', authenticate, requireRole('super_admin', 'store_owner', 'store_manager'), ctrl.adminConfirmNextOpen);
router.put("/admin/orders/:id/terminate", authenticate, ctrl.adminTerminateOrder);

// ── POS / Billing (staff) ─────────────────────────────────────────────────────
router.get('/admin/pos/transactions', authenticate, requireRole('super_admin', 'store_owner', 'store_manager', 'staff'), ctrl.posListTransactions);
router.get('/admin/pos/customers/lookup', authenticate, requireRole('super_admin', 'store_owner', 'store_manager', 'staff'), ctrl.posLookupCustomer);
router.post('/admin/pos/orders',     authenticate, requireRole('super_admin', 'store_owner', 'store_manager', 'staff'), ctrl.posCreateOrder);
router.post('/admin/pos/orders/:id/mark-paid', authenticate, requireRole('super_admin', 'store_owner', 'store_manager', 'staff'), ctrl.posMarkPaid);

// ── Admin customers ───────────────────────────────────────────────────────────
// Platform-wide customers (Gokez's own customer base, not a single store's),
// so super admins only.
router.get('/admin/customers',         authenticate, requireSuperAdmin, ctrl.adminGetCustomers);
router.get('/admin/customer-leads',        authenticate, requireSuperAdmin, ctrl.adminGetCustomerLeads);
router.get('/admin/customer-leads/overview', authenticate, requireSuperAdmin, ctrl.adminGetLeadsOverview);
router.get('/admin/customer-leads/export', authenticate, requireSuperAdmin, ctrl.adminExportMarketingLeads);
router.get('/admin/customer-funnel',       authenticate, requireSuperAdmin, ctrl.adminGetCustomerFunnel);
router.get('/admin/customer-funnel/extended', authenticate, requireSuperAdmin, ctrl.adminGetCustomerFunnelExtended);

// ── QR source registry (super_admin only) ─────────────────────────────────────
router.get('/admin/qr-codes',             authenticate, requireSuperAdmin, ctrl.adminGetQrCodes);
router.post('/admin/qr-codes',            authenticate, requireSuperAdmin, ctrl.adminCreateQrCode);
router.put('/admin/qr-codes/:id',         authenticate, requireSuperAdmin, ctrl.adminUpdateQrCode);
router.delete('/admin/qr-codes/:id',      authenticate, requireSuperAdmin, ctrl.adminArchiveQrCode);
router.get('/admin/qr-codes/:id/image',   authenticate, requireSuperAdmin, ctrl.adminGetQrCodeImage);

// ── Phase 3 funnel instrumentation (public, anonymous, first-party) ───────────
router.post('/funnel/event',   ctrl.postFunnelEvent);
router.post('/funnel/cart',    authenticateCustomerIfPresent, ctrl.postFunnelCart);
router.post('/funnel/campaign', ctrl.postFunnelCampaignTouch);

// ── Install analytics (separate from marketing funnel) ─────────────────────────
router.post('/install/event', ctrl.postInstallEvent);

// ── Install analytics (admin) ─────────────────────────────────────────────────
router.get('/admin/install-analytics', authenticate, requireSuperAdmin, ctrl.adminGetInstallAnalytics);

// ── Admin settings ────────────────────────────────────────────────────────────
router.get('/admin/settings',          authenticate, ctrl.adminGetSettings);     // ?storeId=
router.put('/admin/settings',          authenticate, ctrl.adminUpdateSettings);

// ── Push notifications ────────────────────────────────────────────────────────────────
router.get('/push/vapid-public-key',    ctrl.getVapidPublicKey);
router.post('/push/subscribe/customer', authenticateCustomer, ctrl.customerSavePushSub);
router.post('/push/subscribe/guest',    ctrl.guestSavePushSub);
router.put('/push/guest-consent',       ctrl.guestUpdateMarketingConsent);
router.post('/push/subscribe/admin',    authenticate, ctrl.adminSavePushSub);

// ── DPDP Compliance ──────────────────────────────────────────────────────────
router.post('/auth/logout',                    authenticateCustomer, ctrl.customerLogout);
router.post('/auth/upload/photo',              authenticateCustomer, upload.single('photo'), ctrl.customerUploadPhoto);
router.post('/compliance/deletion',            authenticateCustomer, ctrl.customerRequestDeletion);
router.get('/compliance/deletion',             authenticateCustomer, ctrl.customerGetDeletionStatus);
router.post('/compliance/grievances',          authenticateCustomer, ctrl.customerSubmitGrievance);
router.get('/compliance/grievances',           authenticateCustomer, ctrl.customerGetGrievances);
router.get('/admin/compliance/deletions',      authenticate, requireSuperAdmin, ctrl.adminGetDeletionRequests);
router.put('/admin/compliance/deletions/:id',  authenticate, requireSuperAdmin, ctrl.adminProcessDeletion);
router.get('/admin/compliance/grievances',     authenticate, ctrl.adminGetGrievances);
router.put('/admin/compliance/grievances/:id', authenticate, ctrl.adminRespondGrievance);
router.get('/admin/compliance/audit-logs',     authenticate, requireSuperAdmin, ctrl.adminGetAuditLogs);

// Customer data export + marketing consent
router.post('/compliance/data-export',         authenticateCustomer, ctrl.customerRequestDataExport);
router.get('/compliance/data-export',          authenticateCustomer, ctrl.customerGetDataExport);
router.put('/compliance/marketing-consent',    authenticateCustomer, ctrl.customerUpdateMarketingConsent);
router.get('/compliance/marketing-consent',    authenticateCustomer, ctrl.customerGetMarketingConsent);

// ── Feedback ────────────────────────────────────────────────────────────────────────────────
router.post('/feedback',                       authenticateCustomer, ctrl.customerSubmitFeedback);
router.get('/admin/feedback',                  authenticate, ctrl.adminGetFeedback);

// ── Product suggestions ("Suggest products") ────────────────────────────────────────────────
// Public submit: guests and signed-in customers alike (identity is optional).
router.post('/suggestions',                    authenticateCustomerIfPresent, ctrl.submitProductSuggestion);
router.get('/admin/suggestions',               authenticate, requireSuperAdmin, ctrl.adminGetSuggestions);
router.get('/admin/suggestions/insights',      authenticate, requireSuperAdmin, ctrl.adminGetSuggestionInsights);
router.put('/admin/suggestions/:id/status',    authenticate, requireSuperAdmin, ctrl.adminUpdateSuggestionStatus);

// ── Campaigns ────────────────────────────────────────────────────────────────────────────────
router.get('/admin/campaigns',                 authenticate, ctrl.adminGetCampaigns);
router.post('/admin/campaigns',                authenticate, requireSuperAdmin, ctrl.adminCreateCampaign);
router.put('/admin/campaigns/:id',             authenticate, requireSuperAdmin, ctrl.adminUpdateCampaign);
router.delete('/admin/campaigns/:id',          authenticate, requireSuperAdmin, ctrl.adminDeleteCampaign);
router.get('/admin/campaigns/:id/redemptions',  authenticate, requireSuperAdmin, ctrl.adminGetCampaignRedemptions);
router.post('/admin/campaigns/:id/supersede',   authenticate, requireSuperAdmin, ctrl.adminSupersedeCampaign);

// Promotional web push (super_admin only)
router.get('/admin/promotions',                authenticate, requireSuperAdmin, ctrl.adminGetPromotions);
router.post('/admin/promotions/audience/preview', authenticate, requireSuperAdmin, ctrl.adminPreviewPromotionAudience);
router.post('/admin/promotions/audience/customers', authenticate, requireSuperAdmin, ctrl.adminGetPromotionAudienceCustomers);
router.post('/admin/promotions',               authenticate, requireSuperAdmin, ctrl.adminCreatePromotion);
router.put('/admin/promotions/:id',            authenticate, requireSuperAdmin, ctrl.adminUpdatePromotion);
router.delete('/admin/promotions/:id',         authenticate, requireSuperAdmin, ctrl.adminDeletePromotion);
router.post('/admin/promotions/:id/preview',   authenticate, requireSuperAdmin, ctrl.adminPreviewPromotion);
router.post('/admin/promotions/:id/test',      authenticate, requireSuperAdmin, ctrl.adminTestPromotion);
router.post('/admin/promotions/:id/send',      authenticate, requireSuperAdmin, ctrl.adminSendPromotion);

// Carousel slides (super_admin only)
router.get('/admin/carousel',                  authenticate, requireSuperAdmin, ctrl.adminGetCarouselSlides);
router.get('/admin/carousel/settings',         authenticate, requireSuperAdmin, ctrl.adminGetCarouselSettings);
router.put('/admin/carousel/settings',         authenticate, requireSuperAdmin, ctrl.adminUpdateCarouselSettings);
router.post('/admin/carousel',                 authenticate, requireSuperAdmin, ctrl.adminCreateCarouselSlide);
router.put('/admin/carousel/:id',              authenticate, requireSuperAdmin, ctrl.adminUpdateCarouselSlide);
router.delete('/admin/carousel/:id',           authenticate, requireSuperAdmin, ctrl.adminDeleteCarouselSlide);
router.post('/admin/carousel/reorder',         authenticate, requireSuperAdmin, ctrl.adminReorderCarouselSlides);

// Public campaign routes
router.get('/carousel',                        authenticateCustomerIfPresent, ctrl.getCarouselSlides);
router.get('/carousel/settings',               ctrl.getCarouselSettings);
router.get('/campaigns/welcome',              authenticateCustomerIfPresent, ctrl.getPublicWelcomeOffers);
router.get('/campaigns/eligible',              authenticateCustomerIfPresent, ctrl.getEligibleCampaigns);
router.post('/campaigns/validate',             authenticateCustomer, ctrl.validateCouponCode);

// Homepage sections — public storefront config (enabled only) + admin management
router.get('/home-sections',                   ctrl.getPublicHomeSections);   // ?storeId=
router.get('/admin/home-sections',             authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminGetHomeSections);
router.post('/admin/home-sections',            authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminCreateHomeSection);
router.post('/admin/home-sections/:id/duplicate', authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminDuplicateHomeSection);
router.put('/admin/home-sections/:id',         authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminUpdateHomeSection);
router.delete('/admin/home-sections/:id',      authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminDeleteHomeSection);
router.post('/admin/home-sections/reorder',    authenticate, requireRole('super_admin', 'store_owner'), ctrl.adminReorderHomeSections);
// ── Admin upload ──────────────────────────────────────────────────────────────
router.post('/admin/upload/photo',     authenticate, upload.single('photo'), ctrl.adminUploadPhoto);
router.post('/admin/storage/clean',    authenticate, requireSuperAdmin, ctrl.adminCleanStorage);
router.get('/admin/storage/images',    authenticate, requireSuperAdmin, ctrl.adminListStorageImages);
router.get('/admin/storage/images/:id', authenticate, requireSuperAdmin, ctrl.adminGetStorageImage);
router.post('/admin/storage/images/:id/delete', authenticate, requireSuperAdmin, ctrl.adminDeleteStorageImage);

// ── Inventory ─────────────────────────────────────────────────────────────────
router.get('/admin/inventory',                          authenticate, ctrl.adminGetInventory);
router.get('/admin/inventory/stores',                   authenticate, ctrl.adminGetInventoryStores);
router.get('/admin/inventory/settings',                 authenticate, ctrl.adminGetInventorySettings);
router.put('/admin/inventory/settings',                 authenticate, ctrl.adminUpdateInventorySettings);
router.post('/admin/inventory/bulk-restock',            authenticate, ctrl.adminBulkRestock);
router.post('/admin/inventory/:productId/restock',      authenticate, ctrl.adminRestockProduct);
router.post('/admin/inventory/adjust',                 authenticate, ctrl.adminAdjustStock);
router.post('/admin/inventory/returns/customer',       authenticate, ctrl.adminCustomerReturn);
router.post('/admin/inventory/returns/supplier',       authenticate, ctrl.adminSupplierReturn);
router.post('/admin/inventory/stocktake',              authenticate, ctrl.adminStocktake);
router.post('/admin/inventory/transfers',              authenticate, ctrl.adminCreateTransfer);
router.post('/admin/inventory/transfers/:id/receive',  authenticate, ctrl.adminReceiveTransfer);
router.get('/admin/inventory/transfers',               authenticate, ctrl.adminListTransfers);
router.get('/admin/inventory/movements',              authenticate, ctrl.adminGetInventoryMovements);
router.get('/admin/inventory/valuation-summary',      authenticate, ctrl.adminGetInventoryValuationSummary);
router.get('/admin/inventory/valuation',              authenticate, ctrl.adminGetInventoryValuation);
router.get('/admin/inventory/profitability',          authenticate, ctrl.adminGetInventoryProfitability);
router.put('/admin/inventory/:productId/stock',         authenticate, ctrl.adminSetProductStock);
router.get('/admin/inventory/:productId/history',       authenticate, ctrl.adminGetInventoryHistory);

// ── Referral & Earn (admin, super_admin only) ────────────────────────────────────
router.get('/admin/referral/campaigns',           authenticate, requireSuperAdmin, ctrl.adminGetReferralCampaigns);
router.post('/admin/referral/campaigns',          authenticate, requireSuperAdmin, ctrl.adminCreateReferralCampaign);
router.put('/admin/referral/campaigns/:id',       authenticate, requireSuperAdmin, ctrl.adminUpdateReferralCampaign);
router.post('/admin/referral/campaigns/:id/:action', authenticate, requireSuperAdmin, ctrl.adminReferralCampaignAction);
router.get('/admin/referral/campaigns/history',   authenticate, requireSuperAdmin, ctrl.adminGetReferralCampaignHistory);
router.get('/admin/referral/records',             authenticate, requireSuperAdmin, ctrl.adminGetReferralRecords);
router.get('/admin/referral/records/:id',         authenticate, requireSuperAdmin, ctrl.adminGetReferralRecord);
router.get('/admin/referral/customers',           authenticate, requireSuperAdmin, ctrl.adminGetReferralCustomers);
router.get('/admin/referral/ledger',              authenticate, requireSuperAdmin, ctrl.adminGetReferralLedger);
router.get('/admin/referral/fraud',               authenticate, requireSuperAdmin, ctrl.adminGetReferralFraud);
router.put('/admin/referral/fraud/:id',           authenticate, requireSuperAdmin, ctrl.adminReviewReferralFraud);
router.get('/admin/referral/summary',             authenticate, requireSuperAdmin, ctrl.adminGetReferralSummary);
router.get('/admin/referral/reports/:type',       authenticate, requireSuperAdmin, ctrl.adminGetReferralReport);
router.post('/admin/referral/adjustments',        authenticate, requireSuperAdmin, ctrl.adminAdjustReferral);
router.get('/admin/referral/audit',               authenticate, requireSuperAdmin, ctrl.adminGetReferralAudit);
router.get('/admin/referral/export',              authenticate, requireSuperAdmin, ctrl.adminExportReferralCsv);

// ── Team management ────────────────────────────────────────────────────────────────
// requireStoreAccess authorises the :storeId path parameter. Without it any
// authenticated admin could read or rewrite another store's team by editing the URL.
//
// Role matrix note: store_manager became a real role in migration 056, which also
// retired sales_manager. The valid set is super_admin, store_owner, store_manager,
// delivery_staff and staff, and is enforced by ADMIN_ROLES in middleware.
router.get('/admin/stores/:storeId/team',          authenticate, requireStoreAccess, ctrl.getStoreTeam);
router.post('/admin/stores/:storeId/team',         authenticate, requireStoreAccess, ctrl.addToStoreTeam);
router.put('/admin/stores/:storeId/team/:userId',  authenticate, requireStoreAccess, ctrl.updateStoreTeamMember);
router.delete('/admin/stores/:storeId/team/:userId', authenticate, requireStoreAccess, ctrl.removeFromStoreTeam);
router.get('/admin/users/lookup',                  authenticate, ctrl.lookupUserByPhone);
router.get('/admin/users/:userId/stores',          authenticate, ctrl.getUserStores);
router.put('/admin/stores/:id/deactivate',         authenticate, requireSuperAdmin, ctrl.deactivateStore);

export default router;
