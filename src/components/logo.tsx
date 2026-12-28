import Image from "next/image"
import wordmarkDark from "@/assets/logo-wordmark-dark.png"
import wordmark from "@/assets/logo-wordmark.png"
import { cn } from "@/lib/utils"

export function Logo({ className }: { className?: string }) {
  return (
    <>
      <Image src={wordmark} alt="VOICE" loading="eager" className={cn("w-auto dark:hidden", className)} />
      <Image src={wordmarkDark} alt="VOICE" loading="eager" className={cn("hidden w-auto dark:block", className)} />
    </>
  )
}
