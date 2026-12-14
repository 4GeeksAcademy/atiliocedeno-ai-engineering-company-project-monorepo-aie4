import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  const requestHeaders = new Headers(request.headers);
  const pathname = request.nextUrl.pathname;

  requestHeaders.delete("x-healthcore-role");
  const inventoryPage = pathname.startsWith("/backoffice/inventory/");
  const trackerRequest = pathname.startsWith("/api/tracker/");
  const requiresSession = trackerRequest ||
    pathname === "/dashboard" || pathname === "/domain-lab" ||
    pathname.startsWith("/account/") || pathname.startsWith("/admin/") ||
    pathname === "/talents" || pathname.startsWith("/talents/") ||
    pathname === "/backoffice" || pathname.startsWith("/backoffice/");

  if (requiresSession) {
    const accessToken = request.cookies.get("healthcore_access_token")?.value;
    let isAuthenticated = false;
    let unavailable = false;
    if (accessToken) {
      try {
        const apiBaseUrl = (process.env.HEALTHCORE_API_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
        const token = decodeURIComponent(accessToken);
        const response = await fetch(`${apiBaseUrl}/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        unavailable = response.status >= 500;
        if (response.ok) {
          const account = await response.json();
          isAuthenticated = true;
          requestHeaders.set("x-healthcore-role", account.role === "admin" ? "admin" : "user");
          if (pathname.startsWith("/admin/") && account.role !== "admin") {
            return NextResponse.redirect(new URL("/dashboard", request.url));
          }
        }
      } catch {
        unavailable = true;
      }
    }

    if (!isAuthenticated) {
      if (trackerRequest) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
      const loginUrl = new URL("/login", request.url);
      loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
      if (inventoryPage && accessToken) {
        loginUrl.searchParams.set("reason", unavailable ? "inventory-unavailable" : "inventory-session");
      }
      const response = NextResponse.redirect(loginUrl);
      if (accessToken && !(inventoryPage && unavailable)) response.cookies.delete("healthcore_access_token");
      return response;
    }
  }

  const routeLanguage = pathname === "/talents/en" || pathname.startsWith("/talents/en/")
    ? "en"
    : pathname === "/talents" || pathname.startsWith("/talents/")
      ? "es"
      : request.cookies.get("healthcore_language")?.value;
  requestHeaders.set("x-healthcore-language", routeLanguage === "en" ? "en" : "es");

  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: [
    "/", "/login", "/signup", "/forgot-password", "/reset-password",
    "/api/tracker/:path*", "/account/:path*", "/dashboard", "/admin/:path*", "/domain-lab",
    "/talents", "/talents/:path*", "/backoffice", "/backoffice/:path*",
  ],
};