import type { Metadata } from "next"
import { Geist_Mono, Inter } from "next/font/google"
import { Suspense } from "react"
import { AppHeader, ReviewNavLoading } from "@/components/app-header"
import { ReviewNav } from "@/components/review-nav"
import { ThemeProvider } from "@/components/theme-provider"
import { Toaster } from "@/components/ui/sonner"
import { TooltipProvider } from "@/components/ui/tooltip"
import { staffHintScript } from "@/lib/auth/staff-hint"
import "./globals.css"

const inter = Inter({ variable: "--font-inter", subsets: ["latin"] })
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] })

export const metadata: Metadata = {
  title: { default: "VOICE Story Map", template: "%s · VOICE Story Map" },
  description: "Upload points, group them into stories, and play them back on a map.",
}

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" suppressHydrationWarning className={`${inter.variable} ${geistMono.variable} antialiased`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: staffHintScript }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
          <TooltipProvider>
            {/* usePathname() is URL data; the fallback is the same header without the active tab. */}
            <Suspense fallback={<AppHeader pathname="" adminNav={<ReviewNavLoading />} />}>
              <AppHeader
                adminNav={
                  // Reads the session; streams in after the rest of the header.
                  <Suspense fallback={<ReviewNavLoading />}>
                    <ReviewNav />
                  </Suspense>
                }
                adminMenu={
                  <Suspense fallback={null}>
                    <ReviewNav menu />
                  </Suspense>
                }
              />
            </Suspense>
            <main className="flex min-h-0 flex-1 flex-col">{children}</main>
            <Toaster position="bottom-center" />
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
