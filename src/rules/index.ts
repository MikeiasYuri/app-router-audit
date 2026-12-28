import type { RuleDefinition } from "../types.js";
import { routeMissingMetadataRule } from "./route-missing-metadata.js";
import { routeMetadataConflictRule } from "./route-metadata-conflict.js";
import { clientHeavyPackageImportRule } from "./client-heavy-package-import.js";
import { clientAsyncComponentRule } from "./client-async-component.js";
import { barrelWildcardReexportRule } from "./barrel-wildcard-reexport.js";
import { clientDirectiveMisplacedRule } from "./client-directive-misplaced.js";
import { clientHooksMissingUseClientRule } from "./client-hooks-missing-use-client.js";
import { clientMetadataExportRule } from "./client-metadata-export.js";
import { clientRouteSegmentConfigRule } from "./client-route-segment-config.js";
import { clientRootEntryRule } from "./client-root-entry.js";
import { clientServerOnlyImportRule } from "./client-server-only-import.js";
import { clientUnnecessaryDirectiveRule } from "./client-unnecessary-directive.js";
import { envMissingFromExampleRule } from "./env-missing-from-example.js";
import { envPublicSecretNameRule } from "./env-public-secret-name.js";
import { envServerInClientModuleRule } from "./env-server-in-client-module.js";
import { routeApiMissingHttpExportRule } from "./route-api-missing-http-export.js";
import { routeLowercaseHttpMethodRule } from "./route-lowercase-http-method.js";
import { routeMetadataInRouteHandlerRule } from "./route-metadata-in-route-handler.js";
import { routeMissingDefaultExportRule } from "./route-missing-default-export.js";
import { routeAndPageConflictRule } from "./route-and-page-conflict.js";
import { routeMissingRootLayoutRule } from "./route-missing-root-layout.js";
import { routeNextDocumentImportRule } from "./route-next-document-import.js";
import { routeNextRouterImportRule } from "./route-next-router-import.js";
import { routeUseServerFileDirectiveRule } from "./route-use-server-file-directive.js";
import { routeDuplicateDynamicParamRule } from "./route-duplicate-dynamic-param.js";
import { routeErrorBoundaryMissingUseClientRule } from "./route-error-boundary-missing-use-client.js";
import { routeDefaultExportInRouteHandlerRule } from "./route-default-export-in-route-handler.js";
import { routeImgElementRule } from "./route-img-element.js";
import { routeMetaCharsetTagRule } from "./route-meta-charset-tag.js";
import { routeMetaViewportTagRule } from "./route-meta-viewport-tag.js";
import { routeFontGoogleLinkRule } from "./route-font-google-link.js";
import { routeScriptTagInAppRule } from "./route-script-tag-in-app.js";
import { routeInternalAnchorTagRule } from "./route-internal-anchor-tag.js";
import { routeNextHeadImportRule } from "./route-next-head-import.js";
import { routeMissingErrorBoundaryRule } from "./route-missing-error-boundary.js";
import { routeMissingLoadingBoundaryRule } from "./route-missing-loading-boundary.js";
import { routeGlobalErrorMissingHtmlBodyRule } from "./route-global-error-missing-html-body.js";
import { routeMissingNotFoundRule } from "./route-missing-not-found.js";
import { useServerNonAsyncExportRule } from "./use-server-non-async-export.js";

export const ALL_RULES: RuleDefinition[] = [
  clientDirectiveMisplacedRule,
  clientServerOnlyImportRule,
  clientMetadataExportRule,
  routeErrorBoundaryMissingUseClientRule,
  useServerNonAsyncExportRule,
  envPublicSecretNameRule,
  routeAndPageConflictRule,
  routeMissingRootLayoutRule,
  routeDefaultExportInRouteHandlerRule,
  routeNextDocumentImportRule,
  routeNextRouterImportRule,
  routeUseServerFileDirectiveRule,
  routeDuplicateDynamicParamRule,
  clientRootEntryRule,
  envMissingFromExampleRule,
  routeImgElementRule,
  routeMetaCharsetTagRule,
  routeMetaViewportTagRule,
  routeFontGoogleLinkRule,
  routeScriptTagInAppRule,
  routeInternalAnchorTagRule,
  routeNextHeadImportRule,
  clientUnnecessaryDirectiveRule,
  routeMissingErrorBoundaryRule,
  routeMissingLoadingBoundaryRule,
  routeGlobalErrorMissingHtmlBodyRule,
  routeMissingNotFoundRule,
  barrelWildcardReexportRule,
  routeMissingMetadataRule,
  routeMetadataConflictRule,
  clientHeavyPackageImportRule,
  clientAsyncComponentRule,
  clientHooksMissingUseClientRule,
  routeApiMissingHttpExportRule,
  routeLowercaseHttpMethodRule,
  routeMetadataInRouteHandlerRule,
  clientRouteSegmentConfigRule,
  routeMissingDefaultExportRule,
  envServerInClientModuleRule,
];
