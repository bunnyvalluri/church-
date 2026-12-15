import dynamic from "next/dynamic";
import Hero from "@/components/sections/Hero";
import Footer from "@/components/layout/Footer";
import Navbar from "@/components/layout/Navbar";
import ScrollReveal from "@/components/ui/ScrollReveal";
import ScrollToTopOnMount from "@/components/ui/ScrollToTopOnMount";
import SectionErrorBoundary from "@/components/ui/SectionErrorBoundary";

const NgoShowcase = dynamic(() => import("@/components/sections/NgoShowcase"));
const About = dynamic(() => import("@/components/sections/About"));
const Services = dynamic(() => import("@/components/sections/Services"));
const Events = dynamic(() => import("@/components/sections/Events"));
const Sermons = dynamic(() => import("@/components/sections/Sermons"));
const Contact = dynamic(() => import("@/components/sections/Contact"));

import {
  getHeroContent,
  getStatistics,
  getAboutContent,
  getContacts,
  getPastors,
  getServices,
  getEvents,
} from "@/lib/server/cms";
import { getLatestSermons } from "@/app/actions/sermons";

export const revalidate = 300; // 5-minute Edge CDN ISR caching (paired with /api/cms/revalidate instant purge)

const DEFAULT_THUMBNAIL = "https://images.unsplash.com/photo-1438232992991-995b7058bbb3?w=800&q=80";

function SectionDivider() {
  return (
    <div
      aria-hidden="true"
      className="h-px w-full bg-gradient-to-r from-transparent via-primary/20 dark:via-primary/30 to-transparent pointer-events-none"
    />
  );
}

export default async function Home() {
  // Parallelize data fetching for instant rendering
  const [
    heroData,
    statsData,
    aboutData,
    contactsData,
    pastorsData,
    servicesData,
    eventsData,
    dbSermons,
  ] = await Promise.all([
    getHeroContent(),
    getStatistics(),
    getAboutContent(),
    getContacts(),
    getPastors(),
    getServices(),
    getEvents(),
    getLatestSermons().catch(() => []),
  ]);

  // Format sermons for the component
  const sermonList = Array.isArray(dbSermons) ? dbSermons : [];
  const formattedSermons = sermonList.map((s: any) => {
    let videoId = s.videoUrl || "";
    if (s.videoUrl && s.videoUrl.includes('v=')) {
      videoId = s.videoUrl.split('v=')[1].split('&')[0];
    } else if (s.videoUrl && s.videoUrl.includes('youtu.be/')) {
      videoId = s.videoUrl.split('youtu.be/')[1].split('?')[0];
    }
    return {
      id: s.id,
      title: s.title,
      pastor: s.pastor,
      date: new Date(s.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
      views: s.views >= 1000 ? (s.views / 1000).toFixed(1) + 'K' : s.views.toString(),
      thumbnail: s.thumbnail || DEFAULT_THUMBNAIL, 
      duration: "45:00", 
      category: s.category,
      videoId,
      videoUrl: s.videoUrl,
    };
  });

  return (
    <>
      <ScrollToTopOnMount />
      <div className="sticky top-0 z-[1000] w-full">
        <Navbar />
      </div>
      <main className="min-h-screen overflow-x-hidden relative">
        <Hero initialHeroData={heroData} initialStatsData={statsData} />

        <div className="landing-section">
          <SectionDivider />
          <NgoShowcase />
        </div>

        <div className="landing-section">
          <SectionDivider />
          <About initialAboutData={aboutData} initialContactsData={contactsData} initialPastorsData={pastorsData} />
        </div>

        <div className="landing-section">
          <SectionDivider />
          <Services initialServices={servicesData} />
        </div>

        <div className="landing-section">
          <SectionDivider />
          <SectionErrorBoundary sectionName="Upcoming Events">
            <Events initialEvents={eventsData} />
          </SectionErrorBoundary>
        </div>

        <div className="landing-section">
          <SectionDivider />
          <SectionErrorBoundary sectionName="Latest Sermons">
            <Sermons initialSermons={formattedSermons} />
          </SectionErrorBoundary>
        </div>

        <div className="landing-section">
          <SectionDivider />
          <ScrollReveal delay={0.1}><Contact initialContacts={contactsData} /></ScrollReveal>
          <Footer />
        </div>
      </main>
    </>
  );
}

