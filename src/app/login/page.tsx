import type { Metadata } from "next";
import { Wordmark } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = (await searchParams).next;
  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <section className="relative hidden overflow-hidden bg-ink text-paper lg:flex lg:flex-col lg:justify-between lg:p-16">
        <div className="bg-grain pointer-events-none absolute inset-0 opacity-60" />
        <Wordmark size="lg" tone="paper" />
        <div className="relative max-w-md">
          <p className="eyebrow mb-6">Enquiry desk</p>
          <p className="font-serif text-4xl leading-tight tracking-tight">Every call answered. Every lead handed over with the questions already asked.</p>
        </div>
        <p className="relative text-xs text-paper/50">Internal tool for the Aangan team.</p>
      </section>

      <section className="flex flex-col justify-center px-6 py-16 sm:px-12 lg:px-24">
        <div className="mb-16 lg:hidden">
          <Wordmark size="lg" />
        </div>
        <div className="w-full max-w-sm">
          <p className="eyebrow mb-4">Sign in</p>
          <h1 className="mb-10 font-serif text-3xl leading-tight tracking-tight md:text-4xl">Enquiry desk</h1>
          <LoginForm next={typeof next === "string" ? next : undefined} />
        </div>
      </section>
    </div>
  );
}
