/**
 * `itd-api/rest` — минимальный клиент REST API итд.com.
 *
 * Тот же конвейер запросов, что и у полного `ItdClient`: повторы, очередь по серверным
 * счётчикам частоты, плагины, типизированные ошибки. Без сессии, потока событий
 * и контейнера аккаунтов — их сюда не затянуть даже случайно, границу сторожит
 * `scripts/check-imports.mjs`.
 *
 * @example
 * ```ts
 * import { createRestClient } from 'itd-api/rest';
 *
 * const api = createRestClient({ auth: process.env.ITD_TOKEN });
 * for await (const post of api.posts.iterate({ tab: 'popular' })) {
 *   console.log(post.content);
 * }
 * ```
 *
 * @packageDocumentation
 */

export type { BuilderInput, ItdBuilder } from './builders/base.js';
export { isBuilder } from './builders/base.js';
export { type CommentBuilder, type CommentInput, comment } from './builders/comment.js';
export {
  type AutoSpansOptions,
  autoSpans,
  type MarkupBuilder,
  type MarkupContent,
  type MarkupInput,
  type MarkupSpan,
  markup,
  type TextMarkup,
} from './builders/markup.js';
export { type MessageBuilder, type MessageInput, message } from './builders/message.js';
export {
  type MessageMarkup,
  type MessageMarkupBuilder,
  type MessageMarkupContent,
  type MessageMarkupInput,
  messageMarkup,
} from './builders/message-markup.js';
export { type PollBuilder, type PollInput, poll } from './builders/poll.js';
export {
  type CreatePostInput,
  type PostBuilder,
  type PostInput,
  type PostUpdateInput,
  post,
} from './builders/post.js';
export { type ReportBuilder, type ReportInput, report } from './builders/report.js';
export {
  type FileContent,
  type FileContext,
  type FileInput,
  type FileStreamContent,
  type FileStreamOptions,
  FileTransferMode,
  type FromStreamOptions,
  type LazyFile,
  type StreamFile,
  type UrlFile,
  type UrlFileOptions,
} from './core/attachments/contracts.js';
export { fromStream, fromUrl } from './core/attachments/factories.js';
export type {
  FileResolver,
  PreparedBufferSource,
  PreparedFileSource,
  PreparedStreamSource,
  ResolveFileContext,
  ResolveFileOptions,
} from './core/attachments/resolver.js';
// Авторизация здесь — готовый токен, а не сессия: продлевать его клиент не умеет.
// Вход по паролю, refresh и хранилище живут в полном `ItdClient`.
export {
  type AuthProvider,
  anonymousAuth,
  bearerToken,
  tokenProvider,
} from './core/auth-provider.js';
export { type ItdClock, systemClock } from './core/clock.js';
export { DEFAULT_BASE_URL, LIBRARY_VERSION, STATUS_SERVICE } from './core/config.js';
export type { ClientConnection } from './core/connection.js';
export type { Listener, Unsubscribe } from './core/emitter.js';
export {
  ItdAbortError,
  ItdApiError,
  type ItdApiErrorInit,
  ItdApiErrorKind,
  ItdAuthError,
  ItdConfigError,
  ItdConflictError,
  ItdError,
  ItdErrorKind,
  type ItdFieldErrors,
  ItdFileError,
  ItdFileErrorReason,
  ItdForbiddenError,
  ItdNetworkError,
  ItdNotFoundError,
  ItdPhoneVerificationError,
  ItdRateLimitError,
  ItdServerError,
  ItdStateError,
  ItdTimeoutError,
  ItdValidationError,
  isItdApiError,
  isItdAuthError,
  isItdConflictError,
  isItdError,
  isItdFileError,
  isItdForbiddenError,
  isItdNotFoundError,
  isItdPhoneVerificationError,
  isItdRateLimitError,
  isItdServerError,
  isItdStateError,
  isItdValidationError,
  RateLimitErrorScope,
  TimeoutBudget,
} from './core/errors.js';
export type {
  ClientFeature,
  FeatureBucketDefinition,
  FeatureContext,
  FeatureInstallation,
  FeatureOperationDefinition,
  FeatureRequestOptions,
} from './core/features.js';
export { type Logger, LogLevel } from './core/logger.js';
export type { ManagedClientResource } from './core/managed-resources.js';
export {
  type FeatureOperationId,
  type OperationAnnotations,
  type OperationMetadata,
  OperationMethod,
  RetrySafety,
} from './core/operation.js';
export type {
  ClientHooks,
  ErrorContextHook,
  OperationRequestOptions,
  PaginationOptions,
  RateLimitBucketContext,
  RateLimitBucketOverride,
  RateLimitOptions,
  RawRequestOptions,
  RequestContext,
  RequestExtensions,
  RequestOptions,
  ResponseContext,
  RetryContext,
  RetryDecisionContext,
  RetryOptions,
  RuntimeOptions,
} from './core/options.js';
export type {
  AttemptContext,
  AttemptExtensions,
  AttemptInterceptor,
  AttemptNext,
  ClientPlugin,
  OperationExtensions,
  OperationTransformContext,
  OperationTransformer,
  PluginApi,
  PluginTeardown,
} from './core/plugins/contracts.js';
export { RuntimeMode } from './core/runtime.js';
export { RateLimitPacing } from './core/scheduling/pacing.js';
export type { RateLimitBucketState } from './core/scheduling/rate-limit.js';
export type { ServiceDefinition } from './core/services.js';
export type { QueryParams, QueryValue } from './core/url.js';
export {
  BUCKET_LIMITS,
  DEFAULT_RATE_LIMIT_BUCKET,
  type RateLimitBucket,
} from './domain/buckets.js';
export {
  ALLOWED_MIME_TYPES,
  type AllowedMimeType,
  AUDIO_MIME_TYPES,
  type AudioMimeType,
  IMAGE_MIME_TYPES,
  type ImageMimeType,
  VIDEO_MIME_TYPES,
  type VideoMimeType,
} from './domain/mime.js';
export {
  type BuiltInOperationId,
  type CustomOperationId,
  type ItdOperationDefinition as OperationDefinition,
  isBuiltInOperationId,
  OPERATIONS,
  type OperationId,
  operationBucket,
  operationMethod,
  operationRetrySafety,
} from './domain/operations.js';
export type {
  ChatMessageContent,
  CreateCommentInput,
  CreatePollInput,
  CreatePostData,
  CreateReportInput,
  SendChatMessageInput,
  UpdatePostInput,
} from './domain/params.js';
export { toDate, utcStampToIso } from './domain/time.js';
export type { Session } from './models/account.js';
export type {
  BannerDrawing,
  BannerDrawingOperation,
  BannerDrawingPoint,
  UploadedBannerDrawing,
} from './models/banner-drawing.js';
export { BannerDrawingTool } from './models/banner-drawing.js';
export {
  ChatActionType,
  type ChatAttachment,
  type ChatChange,
  type ChatDeletedMessages,
  type ChatDirectResult,
  type ChatEditedMessage,
  type ChatFileLink,
  type ChatFirstMessage,
  type ChatForwardedMessages,
  type ChatHistoryPage,
  type ChatListPage,
  ChatMediaCategory,
  type ChatMediaItem,
  type ChatMediaPage,
  type ChatMessage,
  type ChatMessageReactions,
  type ChatPresence,
  type ChatPreview,
  type ChatReaction,
  type ChatReactionCatalog,
  type ChatReactionCount,
  ChatReactionType,
  type ChatReadCursor,
  type ChatReadResult,
  type ChatReply,
  type ChatSentMessage,
  type ChatSummary,
  type ChatTextEntity,
  type ChatUnreadState,
  type ChatUpdate,
  type ChatUpdatesPage,
  ChatUpdateType,
  type ChatUploadedFile,
  type ChatUploadOptions,
} from './models/chats.js';
export type { IsoDate, Span, UserId, UserRef } from './models/common.js';
export type {
  Attachment,
  Comment,
  CommentReplyTo,
  CommentUpdateResult,
  Hashtag,
  LikeResult,
  OriginalPost,
  PinPostResult,
  Poll,
  PollOption,
  Post,
  PostBase,
  PostCounters,
  PostStats,
  PostUpdateResult,
  UpdateResultBase,
} from './models/content.js';
export { isMyProfile } from './models/guards.js';
export type {
  LegalDocument,
  LegalDocumentBlock,
  LegalDocumentSummary,
  LegalDocumentVersion,
} from './models/legal.js';
export { LegalDocumentBlockType, LegalDocumentScope } from './models/legal.js';
export type { Notification, NotificationSettings } from './models/notifications.js';
export type {
  Announcement,
  AnnouncementButton,
  ChangelogEntry,
  Clan,
  Portal,
  Report,
  VerificationStatus,
} from './models/platform.js';
export {
  type CreateShopOrderInput,
  type ShopConsent,
  type ShopConsentContext,
  ShopConsentKind,
  type ShopCreatedOrder,
  type ShopDeliveryCalculation,
  type ShopDeliveryCity,
  type ShopDeliveryCountry,
  type ShopDeliveryDestination,
  type ShopDeliveryPoint,
  type ShopOrder,
  type ShopOrderAccessSession,
  type ShopOrderAccessVerification,
  type ShopOrderBase,
  type ShopOrderDelivery,
  type ShopOrderItem,
  type ShopOrderItemInput,
  ShopOrderStatus,
  type ShopOrderSummary,
  type ShopOrderSupport,
  type ShopPayment,
  type ShopProduct,
  ShopProductCategory,
  type ShopProductColor,
  type ShopProductSpec,
  ShopProductStatus,
  type ShopRecipient,
  type ShopSizeChart,
  type ShopSizeChartRow,
} from './models/shop.js';
export type {
  PlatformStatus,
  ServiceStatus,
  StatusDay,
  StatusIncidentLine,
} from './models/status.js';
export { statusDays } from './models/status-helpers.js';
export {
  type InternationalSubscriptionCapability,
  type InternationalSubscriptionCheckout,
  InternationalSubscriptionCheckoutMode,
  type InternationalSubscriptionOffer,
  type PaymentMethod,
  PaymentMethodType,
  type Subscription,
  SubscriptionCheckoutKind,
  type SubscriptionCheckoutState,
  SubscriptionCheckoutStatus,
  type SubscriptionCheckoutSubject,
  type SubscriptionGift,
  type SubscriptionOffer,
  type SubscriptionPayment,
  SubscriptionPaymentProvider,
  type SubscriptionQuote,
  type SubscriptionRenewalAgreement,
} from './models/subscription.js';
export type {
  Actor,
  Author,
  AuthState,
  AuthUser,
  BlockedByMeProfile,
  BlockedByThemProfile,
  BlockedUser,
  FollowResult,
  LastSeen,
  MessageAllowlistMembership,
  MessageAllowlistUser,
  MyProfile,
  Pin,
  PinsResult,
  PrivacySettings,
  Profile,
  PublicProfile,
  PublicProfileResult,
  SubscriptionState,
  UserBase,
  UsernameAvailability,
  UserSummary,
} from './models/users.js';
export { type NotificationEvent, normalizeNotification } from './notifications/normalize.js';
export { formatNotificationText } from './notifications/text.js';
export { canonicalNotificationType, isKnownNotificationType } from './notifications/type-map.js';
export { resolveNotificationUrl } from './notifications/url.js';
export type { AccountLifecycleResource } from './resources/account/lifecycle.js';
export {
  type ChatListParams,
  ChatsResource,
  type ForwardChatMessagesInput,
  type SetChatReactionsInput,
} from './resources/chats.js';
export type { CommentsResource, RepliesParams } from './resources/comments.js';
export type { FilesResource, UploadedFile, UploadOptions } from './resources/files.js';
export type { HashtagPostsParams, HashtagsResource } from './resources/hashtags.js';
export type { LegalResource } from './resources/legal.js';
export type {
  NotificationListParams,
  NotificationsResource,
  UpdateNotificationSettingsInput,
} from './resources/notifications.js';
export type { Page, PageState, PaginatorOptions } from './resources/pagination.js';
export { mapPage, PaginationMode, Paginator } from './resources/pagination.js';
export type {
  PlatformClientVersion,
  PlatformResource,
  PlatformVersions,
} from './resources/platform.js';
export type {
  CommentsParams,
  FeedParams,
  PostsResource,
  UserPostsParams,
} from './resources/posts.js';
export type { ReportsResource } from './resources/reports.js';
export type { SearchResource, SearchResult } from './resources/search.js';
export type {
  CreateShopOrderOptions,
  PayShopOrderOptions,
  ShopConsentsResource,
  ShopDeliveryResource,
  ShopOrderRequestOptions,
  ShopOrdersResource,
  ShopProductsResource,
  ShopResource,
} from './resources/shop.js';
export type {
  SubscriptionBindCardOptions,
  SubscriptionCheckoutInput,
  SubscriptionCheckoutReleaseInput,
  SubscriptionCheckoutTerms,
  SubscriptionGiftInput,
  SubscriptionPaymentInput,
  SubscriptionPayOptions,
  SubscriptionResource,
} from './resources/subscription.js';
export type {
  DwellEntry,
  InteractionEntry,
  PhotoOpenInput,
  TelemetryBatch,
  TelemetryBatchOptions,
  TelemetryClock,
  TelemetryOptions,
  TelemetryResource,
  VideoProgressInput,
  ViewTracker,
  ViewTrackerInput,
  ViewTrackerOptions,
} from './resources/telemetry.js';
export type {
  MessageAllowlistParams,
  UpdatePrivacyInput,
  UpdateProfileInput,
  UserListParams,
  UsersResource,
} from './resources/users.js';
export type { VerificationResource } from './resources/verification.js';
export { createRestClient, ItdRestClient, type RestClientOptions } from './rest/client.js';
export {
  createShopFeature,
  type ShopFeatureApi,
  type ShopFeatureOptions,
} from './shop/feature.js';
export {
  createShopOrderAccessStorage,
  MemoryShopOrderAccessStorage,
  type ShopOrderAccessStorage,
  type ShopOrderAccessStorageAdapterOptions,
} from './shop/order-access.js';
export {
  type ParseMarkupOptions,
  parseHtml,
  parseMarkdown,
} from './spans/parse.js';
export { type RenderSpansOptions, renderSpans, SpanRenderFormat } from './spans/render.js';
export type { Loose } from './types/enums.js';
export {
  AccessType,
  AttachmentType,
  CommentSort,
  FeedTab,
  IncidentKind,
  InteractionType,
  ItdErrorCode,
  LastSeenUnit,
  LikesVisibility,
  MessageAccess,
  NotificationType,
  ReportReason,
  ReportTargetType,
  ServiceState,
  SpanType,
  UsernameUnavailableReason,
  ViewReason,
  ViewSource,
  WallAccess,
} from './types/enums.js';
