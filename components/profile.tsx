"use client";
import { useEffect, useState } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

export function Profile() {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const ensureUser = useMutation(api.users.ensureCurrentUser);
  const user = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [error, setError] = useState(false);
  useEffect(() => { if (isAuthenticated) void ensureUser({}).catch(() => setError(true)); }, [isAuthenticated, ensureUser]);
  if (isLoading) return <p className="mt-6">Connecting to your account…</p>;
  if (!isAuthenticated) return <p className="mt-6" role="alert">Could not authenticate with Convex. Check the Clerk and Convex configuration.</p>;
  if (error) return <p className="mt-6" role="alert">Could not initialize your account. Please reload or contact the operator.</p>;
  if (!user) return <p className="mt-6">Preparing your account…</p>;
  return <p className="mt-6">Signed in. Your account is ready.</p>;
}
