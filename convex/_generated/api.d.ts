/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as admin from "../admin.js";
import type * as automationDelivery from "../automationDelivery.js";
import type * as automationDispatch from "../automationDispatch.js";
import type * as automationProtocol from "../automationProtocol.js";
import type * as automationReplay from "../automationReplay.js";
import type * as automationStore from "../automationStore.js";
import type * as crons from "../crons.js";
import type * as domain from "../domain.js";
import type * as http from "../http.js";
import type * as loans from "../loans.js";
import type * as operators from "../operators.js";
import type * as tools from "../tools.js";
import type * as users from "../users.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  admin: typeof admin;
  automationDelivery: typeof automationDelivery;
  automationDispatch: typeof automationDispatch;
  automationProtocol: typeof automationProtocol;
  automationReplay: typeof automationReplay;
  automationStore: typeof automationStore;
  crons: typeof crons;
  domain: typeof domain;
  http: typeof http;
  loans: typeof loans;
  operators: typeof operators;
  tools: typeof tools;
  users: typeof users;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
