import "@fontsource/cairo/400.css";
import "@fontsource/cairo/600.css";
import "@fontsource/cairo/700.css";
import "@fontsource/cairo/800.css";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";
import { supabase } from "@/integrations/supabase/client";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider, useAuth } from "@/lib/auth";
import { ThemeProvider } from "@/lib/theme";
import { LoginScreen } from "@/components/LoginScreen";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4" dir="rtl">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-extrabold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-bold">الصفحة غير موجودة</h2>
        <p className="mt-2 text-sm text-muted-foreground">الصفحة التي تبحث عنها غير متاحة أو تم نقلها.</p>
        <div className="mt-6">
          <Link to="/" className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:opacity-90">
            العودة للرئيسية
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4" dir="rtl">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-bold">حدث خطأ غير متوقع</h1>
        <p className="mt-2 text-sm text-muted-foreground">يمكنك إعادة المحاولة أو العودة للرئيسية.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => router.invalidate()}
            className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-primary-foreground hover:opacity-90"
          >
            إعادة المحاولة
          </button>
          <a href="/" className="rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent">
            الرئيسية
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "الشوره ماركت — نظام الجرد وإدارة المخزون" },
      { name: "description", content: "نظام احترافي لإدارة المخزون والجرد اليومي والأسبوعي والشهري لمتجر الشوره ماركت." },
      { property: "og:title", content: "الشوره ماركت — نظام الجرد وإدارة المخزون" },
      { property: "og:description", content: "نظام احترافي لإدارة المخزون والجرد اليومي والأسبوعي والشهري لمتجر الشوره ماركت." },
      { property: "og:type", content: "website" },
      { name: "twitter:title", content: "الشوره ماركت — نظام الجرد وإدارة المخزون" },
      { name: "twitter:description", content: "نظام احترافي لإدارة المخزون والجرد اليومي والأسبوعي والشهري لمتجر الشوره ماركت." },
      { property: "og:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/PmqmG1G3sXXLA2H28YhwHT9oWre2/social-images/social-1781992013724-150130.webp" },
      { name: "twitter:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/PmqmG1G3sXXLA2H28YhwHT9oWre2/social-images/social-1781992013724-150130.webp" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function Gate() {
  const { isAuthed } = useAuth();
  if (!isAuthed) return <LoginScreen />;
  return (
    <>
      <InventoryRealtimeSync />
      <Outlet />
    </>
  );
}

function InventoryRealtimeSync() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const tables = [
      "daily_sales",
      "purchases",
      "products",
      "price_history",
      "cigarette_sales",
      "manual_sales",
      "taqseemat_profits",
      "taqseemat_withdrawals",
      "profit_withdrawals",
      "profit_expenses",
      "obligations",
      "debts",
      "debt_item_catalog",
      "debt_items",
      "debt_payments",
    ];
    let channel = supabase.channel("inventory-pages-sync");
    for (const table of tables) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        () => {
          void queryClient.invalidateQueries();
        },
      );
    }

    channel.subscribe((status) => {
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
        console.error(`[Inventory sync] Realtime subscription failed: ${status}`);
      }
    });

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [queryClient]);

  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <Gate />
          <Toaster richColors position="top-center" dir="rtl" />
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
