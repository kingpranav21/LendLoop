"use client";
import { useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
const client = url ? new ConvexReactClient(url) : null;
export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  if (!client) return <main className="mx-auto max-w-7xl p-8" role="alert">Missing NEXT_PUBLIC_CONVEX_URL. See the setup instructions in the README.</main>;
  return <ConvexProviderWithClerk client={client} useAuth={useAuth}>{children}</ConvexProviderWithClerk>;
}
