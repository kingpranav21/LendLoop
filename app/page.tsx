import { SignInButton, Show, UserButton } from "@clerk/nextjs";
import { Suspense } from "react";
import { Profile } from "@/components/profile";

export default function Home() {
  return <main className="mx-auto max-w-3xl p-8"><header className="flex items-center justify-between"><h1 className="text-3xl font-bold">LendLoop</h1><Suspense fallback={<span>Loading account…</span>}><Show when="signed-out"><SignInButton mode="modal"><button className="rounded bg-slate-900 px-4 py-2 text-white">Sign in</button></SignInButton></Show><Show when="signed-in"><UserButton /></Show></Suspense></header><p className="mt-6 text-lg">Borrow what you need. Lend what you don&apos;t.</p><Suspense fallback={<p className="mt-6">Loading account…</p>}><Show when="signed-in"><Profile /></Show><Show when="signed-out"><p className="mt-6">Sign in to access your account.</p></Show></Suspense></main>;
}
