import { FeaturedStories } from "@/components/home/featured-stories"
import { Hero } from "@/components/home/hero"
import { HomeFooter } from "@/components/home/home-footer"

/** The home page. The map is at /map; old `/?point=` links redirect there (next.config.ts). */
export default function HomePage() {
  return (
    <>
      <Hero />
      <FeaturedStories />
      <HomeFooter />
    </>
  )
}
