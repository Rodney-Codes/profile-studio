// @ts-nocheck
import React, { useState, useEffect, useRef } from 'react';
import { Menu, X, Mail, ArrowRight, Sparkles, Server, ArrowUp, Download, Moon, Sun } from 'lucide-react';
import SkillChart from './components/SkillChart';
import PortfolioImpact from '../../../PortfolioImpact';
import PortfolioTechRibbon from '../../../PortfolioTechRibbon';
import PortfolioProjects from '../../../PortfolioProjects.jsx';
import { approachIcons } from '../../../approachIcons';
import { applyFormat2Theme, readStoredTheme, storeFormat2Theme } from '../../lib/format2Theme.js';
import { portfolioTarget, previewTarget } from '../../../portfolioNavigation';

const NAV_ITEMS = [
  { label: 'Intro', href: '#intro' },
  { label: 'About', href: '#about' },
  { label: 'Skills', href: '#skills' },
  { label: 'Approach', href: '#approach' },
  { label: 'Experience', href: '#experience' },
  { label: 'Projects', href: '#projects' },
];

const STEP_COLORS = [
  'bg-blue-100 border-blue-500 text-blue-600',
  'bg-purple-100 border-purple-500 text-purple-600',
  'bg-emerald-100 border-emerald-500 text-emerald-600',
  'bg-orange-100 border-orange-500 text-orange-600',
];

// Custom LinkedIn Icon with latest design
const LinkedInIcon = ({ size = 20, className = "" }: { size?: number; className?: string }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="currentColor"
    className={className}
  >
    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/>
  </svg>
);

// Helper: calendar months between start and end (month + year granularity, resume-style ranges)
const calculateDuration = (period: string): string => {
  const raw = String(period || "").trim();
  const parts = raw.split(/\s*(?:--|–|-)\s*/).map((p) => p.trim()).filter(Boolean);
  if (parts.length !== 2) return "";

  const monthMap: { [key: string]: number } = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
  };

  const parseBoundary = (dateStr: string): Date | null => {
    const s = dateStr.trim();
    if (!s) return null;
    if (s.toLowerCase() === "present") return new Date();
    const tokens = s.split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return null;
    const monthTok = tokens[0].toLowerCase();
    const yearTok = tokens[tokens.length - 1];
    const key = monthTok.length >= 3 ? monthTok.slice(0, 3) : monthTok;
    const mi = monthMap[key];
    if (mi === undefined) return null;
    let y = parseInt(yearTok, 10);
    if (Number.isNaN(y)) return null;
    if (y < 100) y = y >= 70 ? 1900 + y : 2000 + y;
    return new Date(y, mi, 1);
  };

  const startDate = parseBoundary(parts[0]);
  const endDate = parseBoundary(parts[1]);
  if (!startDate || !endDate) return "";
  if (startDate.getTime() > endDate.getTime()) return "";

  const months =
    (endDate.getFullYear() - startDate.getFullYear()) * 12 +
    (endDate.getMonth() - startDate.getMonth());
  const clamped = Math.max(0, months);
  const years = Math.floor(clamped / 12);
  const remainingMonths = clamped % 12;

  if (years === 0) {
    return `${remainingMonths} ${remainingMonths === 1 ? "month" : "months"}`;
  }
  if (remainingMonths === 0) {
    return `${years} ${years === 1 ? "year" : "years"}`;
  }
  return `${years} ${years === 1 ? "year" : "years"} ${remainingMonths} ${remainingMonths === 1 ? "month" : "months"}`;
};

function renderInlineBold(text: string) {
  const parts = String(text || "").split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={`${part}-${idx}`}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={`${part}-${idx}`}>{part}</React.Fragment>;
  });
}

function ProfilePortrait({ src, alt, initials, width = 100, height = 100, offsetX = 0, offsetY = 0, rotation = 0, cutout }: {
  src: string; alt: string; initials: string; width?: number; height?: number;
  offsetX?: number; offsetY?: number; rotation?: number; cutout?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const clipId = React.useId();
  if (!src || failed) {
    return <span aria-hidden="true" className="absolute inset-0 grid place-items-center rounded-full bg-slate-100 text-6xl font-bold text-blue-500">
      {initials}
    </span>;
  }
  const image = <div className="absolute inset-0"
    style={{ transform: `translate(${offsetX}%, ${offsetY}%) rotate(${rotation}deg)` }}>
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      className={`absolute inset-0 h-full w-full ${cutout ? 'object-contain object-bottom' : 'object-cover object-center'}`}
      style={{ transform: `scale(${width / 100}, ${height / 100})`, transformOrigin: cutout ? 'center bottom' : 'center' }}
      onError={() => setFailed(true)}
    />
  </div>;
  if (!cutout) return <div className="absolute inset-0 overflow-hidden rounded-full">{image}</div>;

  return <>
    <svg className="absolute" width="0" height="0" aria-hidden="true">
      <defs>
        <clipPath id={clipId} clipPathUnits="objectBoundingBox">
          {/* Open the top center for the head and follow the circle around the sides and bottom. */}
          <path d="M .22 -.6 H .78 V .08575 A .5 .5 0 1 1 .22 .08575 Z" />
        </clipPath>
      </defs>
    </svg>
    <div className="absolute inset-0" style={{ clipPath: `url(#${clipId})` }}>{image}</div>
  </>;
}

const App: React.FC<{
  data: any;
  resumeLink?: { href: string; label: string; download?: boolean };
}> = ({ data, resumeLink }) => {
  const [activeSection, setActiveSection] = useState('intro');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [colorMode, setColorMode] = useState(() => readStoredTheme('dark'));
  const { hero, approach, skillsSection } = data;

  // Skills Animation State
  const [skillsVisible, setSkillsVisible] = useState(false);
  const skillsRef = useRef<HTMLElement>(null);

  // Experience Animation State
  const [experienceVisible, setExperienceVisible] = useState(false);
  const experienceRef = useRef<HTMLElement>(null);

  // Navbar Animation Refs
  const tabsRef = useRef<{ [key: string]: HTMLAnchorElement | null }>({});
  const [navIndicatorStyle, setNavIndicatorStyle] = useState({ left: 0, width: 0, opacity: 0 });

  // Manual Scroll Tracker to prevent Observer interference
  const isManualScroll = useRef(false);

  // Scroll To Top State
  const [showScrollTop, setShowScrollTop] = useState(false);
  const { displayName, initials: logoInitials, availability, introduction: aboutText, headline: heroTaglineText } = hero;
  const { email: emailUrl, linkedin: linkedInUrl } = data.contact;
  const scheduleCallUrl = emailUrl ? `${emailUrl}?subject=${encodeURIComponent('Meeting request')}` : '';
  const coreSkills = hero.coreSkills.join(", ");
  const profilePhotoAlt = displayName || data.name.trim() || "Profile photo";
  const projectBadgeDefault = data.projectBadgeDefault;
  const parseStartDate = (range: string) => {
    const from = String(range || "").split(/\s*(?:--|–|-)\s*/)[0]?.trim();
    const [mon, yr] = from.split(/\s+/);
    if (!mon || !yr) return null;
    const monthMap: Record<string, number> = {
      jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
      jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
    };
    const month = monthMap[mon.toLowerCase()];
    const year = Number(yr);
    if (month == null || Number.isNaN(year)) return null;
    return new Date(year, month, 1);
  };
  const startDates = (data?.experience || [])
    .map((row: any) => parseStartDate(row?.dates))
    .filter(Boolean) as Date[];
  const earliestStart = startDates.length
    ? new Date(Math.min(...startDates.map((d) => d.getTime())))
    : null;
  const yearsExperience = earliestStart
    ? Math.max(1, Math.floor((Date.now() - earliestStart.getTime()) / (1000 * 60 * 60 * 24 * 365.25)))
    : null;
  const yearsBadgeText = yearsExperience === null ? '' : `${yearsExperience}+`;
  const experienceBadge = hero?.badges?.experience;
  const projectsBadge = hero?.badges?.projects;
  const skillsBadge = hero?.badges?.skills;
  const profileExperience = (data?.experience || []).map((job: any) => {
    const rawAchievements = Array.isArray(job?.bullets)
      ? job.bullets
      : Array.isArray(job?.achievements)
        ? job.achievements
        : [];
    return {
      id: job.id,
      role: job?.title || job?.role || "",
      company: job?.company || "",
      location: job?.location || "",
      period: job?.dates || job?.period || "",
      achievements: rawAchievements.map((line: unknown) => String(line ?? "").trim()).filter(Boolean),
    };
  });
  const hasExperience = profileExperience.length > 0;
  const hasProjects = Boolean(data?.projectsSection?.projects?.length);
  const hasAbout = Boolean(data.about.subtitle || data.about.cards.length);
  const hasRadar = skillsSection.axes.some(axis => axis.label);
  const hasCoreSkills = Boolean(skillsSection.description || skillsSection.tools.length || hasRadar);
  const hasRibbon = skillsSection.logos.length > 0;
  const hasApproach = Boolean(approach.headline || approach.subtext || approach.quote || approach.cards.length || approach.steps.length);
  const navItems = NAV_ITEMS.filter(item => ({
    '#intro': true, '#about': hasAbout, '#skills': hasCoreSkills || hasRibbon, '#approach': hasApproach,
    '#experience': hasExperience, '#projects': hasProjects,
  })[item.href]);
  // Update Navbar Indicator Position on activeSection change or Resize
  useEffect(() => {
    const updatePosition = () => {
      const activeTab = tabsRef.current[activeSection];
      if (activeTab) {
        setNavIndicatorStyle({
          left: activeTab.offsetLeft,
          width: activeTab.offsetWidth,
          opacity: 1
        });
      } else {
        setNavIndicatorStyle(previous => ({ ...previous, opacity: 0 }));
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    return () => window.removeEventListener('resize', updatePosition);
  }, [activeSection, hasAbout, hasCoreSkills, hasRibbon, hasApproach, hasExperience, hasProjects]);

  // Scroll Listener for "Back to Top" button
  useEffect(() => {
    const handleScroll = () => {
      if (window.scrollY > 400) {
        setShowScrollTop(true);
      } else {
        setShowScrollTop(false);
      }
    };

    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    applyFormat2Theme(colorMode);
  }, [colorMode]);

  const toggleColorMode = () => {
    const next = colorMode === 'dark' ? 'light' : 'dark';
    storeFormat2Theme(next);
    setColorMode(next);
  };

  // Smooth scroll handler
  const scrollToSection = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    e.preventDefault();
    const targetId = href.substring(1);

    // 1. Immediately update active section so the pill animates directly to target
    setActiveSection(targetId);
    setMobileMenuOpen(false);

    // 2. Set manual scroll flag to block intersection observer updates
    isManualScroll.current = true;

    const element = document.querySelector(href);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });

      // 3. Reset flag after sufficient time for scroll to complete
      setTimeout(() => {
        isManualScroll.current = false;
      }, 1000);
    }
  };

  const scrollToTop = (e: React.MouseEvent) => {
    e.preventDefault();
    setActiveSection('intro');
    isManualScroll.current = true;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    setTimeout(() => { isManualScroll.current = false; }, 1000);
  };

  // Intersection observer for scrolling
  useEffect(() => {
    setActiveSection(previous => document.getElementById(previous) ? previous : 'intro');
    const sectionObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          // Only update if not currently performing a manual scroll
          if (entry.isIntersecting && !isManualScroll.current) {
            setActiveSection(entry.target.id);
          }
        });
      },
      { rootMargin: '-112px 0px -65% 0px' }
    );

    document.querySelectorAll('section[id]').forEach((section) => {
      sectionObserver.observe(section);
    });

    const skillsObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setSkillsVisible(true);
          skillsObserver.disconnect();
        }
      },
      { threshold: 0.2 }
    );

    if (skillsRef.current) {
      skillsObserver.observe(skillsRef.current);
    }

    const experienceObserver = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          setExperienceVisible(true);
          experienceObserver.disconnect();
        }
      },
      { threshold: 0.05, rootMargin: "0px 0px -8% 0px" }
    );

    if (experienceRef.current) {
      experienceObserver.observe(experienceRef.current);
    }

    return () => {
      sectionObserver.disconnect();
      skillsObserver.disconnect();
      experienceObserver.disconnect();
    };
  }, [hasAbout, hasCoreSkills, hasRibbon, hasApproach, hasExperience, hasProjects]);

  return (
    <main id="main"
      className="format2-app min-h-screen bg-[#fafafa] text-slate-900 font-sans selection:bg-blue-100 selection:text-blue-900 relative"
      data-color-mode={colorMode}
    >

      {/* Decorative Top-Left Circle */}
      <div className="format2-deco-blob fixed -top-20 -left-20 w-80 h-80 bg-blue-100/60 rounded-full blur-3xl pointer-events-none -z-10"></div>

      {/* Navigation - Floating iOS Liquid Pill */}
      <nav className="format2-navigation fixed top-0 w-full z-40 pointer-events-none">
        <div className="max-w-6xl mx-auto px-6 h-24 flex items-center justify-between">
          {/* Logo */}
          <a {...portfolioTarget('intro/initials')} href="#" onClick={scrollToTop} className="pointer-events-auto relative group">
            <div className="flex items-center gap-0.5 font-bold text-xl tracking-tighter font-mono px-5 py-2">
              {hero.logoStyle === 'code' && <span className="text-blue-500 transition-transform duration-300 group-hover:-translate-x-1">{'<'}</span>}
              <span className="text-slate-900">{logoInitials}</span>
              {hero.logoStyle === 'code' && <span className="text-blue-500 transition-transform duration-300 group-hover:translate-x-1">{'/>'}</span>}
            </div>
          </a>

          {/* Desktop Nav - Centered Liquid Pill with Smooth Animation */}
          <div className="pointer-events-auto hidden md:block absolute left-1/2 top-6 -translate-x-1/2">
            <div
              className="format2-nav-pill relative flex items-center gap-1 bg-white/70 backdrop-blur-xl backdrop-saturate-150 border border-white/20 ring-1 ring-black/5 rounded-full px-2 py-1.5 shadow-lg shadow-slate-200/20"
            >
              {/* Sliding Background Pill */}
              <div
                className="absolute bg-slate-900 rounded-full shadow-md transition-all duration-700 ease-[cubic-bezier(0.25,0.8,0.25,1)]"
                style={{
                  left: navIndicatorStyle.left,
                  width: navIndicatorStyle.width,
                  height: 'calc(100% - 12px)', // vertical padding adjustment
                  top: '6px',
                  opacity: navIndicatorStyle.opacity
                }}
              />

              {navItems.map((item) => (
                <a
                  key={item.label}
                  data-portfolio-trigger={item.href.slice(1)}
                  href={item.href}
                  ref={(el) => { tabsRef.current[item.href.substring(1)] = el; }}
                  onClick={(e) => scrollToSection(e, item.href)}
                  className={`relative z-10 px-3 lg:px-5 py-2 text-sm font-medium rounded-full transition-colors duration-300 ${
                    activeSection === item.href.substring(1)
                      ? 'text-white'
                      : 'text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>

          {/* Header actions: theme toggle + mobile menu */}
          <div className="pointer-events-auto flex items-center gap-2 relative z-50">
            <button
              type="button"
              className="format2-header-btn p-2 bg-white rounded-full border border-slate-100 shadow-sm text-slate-600 hover:text-blue-600 hover:border-blue-200 transition-colors"
              onClick={toggleColorMode}
              aria-label={colorMode === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={colorMode === 'dark' ? 'Light mode' : 'Dark mode'}
            >
              {colorMode === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
            </button>
            <button
              type="button"
              className="format2-header-btn md:hidden p-2 bg-white rounded-full border border-slate-100 shadow-sm text-slate-600 hover:text-blue-600 hover:border-blue-200 transition-colors"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? 'Close menu' : 'Open menu'}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Nav Overlay */}
        {mobileMenuOpen && (
          <div className="format2-mobile-menu pointer-events-auto md:hidden absolute top-24 left-4 right-4 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-2xl p-4 flex flex-col gap-2 shadow-2xl animate-slide-up z-50">
            {navItems.map((item) => (
              <a
                key={item.label}
                data-portfolio-trigger={item.href.slice(1)}
                href={item.href}
                onClick={(e) => scrollToSection(e, item.href)}
                className={`text-slate-600 hover:text-black hover:bg-slate-50 px-4 py-3 rounded-xl font-medium transition-colors ${
                   activeSection === item.href.substring(1) ? 'bg-slate-50 text-black' : ''
                }`}
              >
                {item.label}
              </a>
            ))}
          </div>
        )}
      </nav>

      {/* Hero Section */}
      <section {...portfolioTarget('intro')} id="intro" className="scroll-mt-28 pt-32 pb-20 px-6 max-w-7xl mx-auto flex flex-col md:flex-row items-center gap-20 min-h-[85vh] justify-center overflow-x-clip">
        <div className="flex-1 flex flex-col items-start z-10 w-full md:w-auto max-w-2xl">

          {/* Group 1: Identity */}
          <div className="mb-10 space-y-4">
             {displayName && <h1 {...previewTarget('intro/displayName')} className="text-6xl md:text-7xl lg:text-8xl font-bold text-slate-900 tracking-tighter leading-none">
               <span className="block">Hi, I'm</span>
               <span className="block text-blue-500 mt-2">{displayName}{/[.!?]$/.test(displayName) ? "" : "."}</span>
             </h1>}
             {heroTaglineText && <h2 {...previewTarget('intro/headline')} className="text-2xl md:text-3xl font-semibold text-slate-900 tracking-tight leading-snug">
               {heroTaglineText}
             </h2>}
             <p className="text-lg text-slate-500 leading-relaxed max-w-xl whitespace-pre-line">
               {aboutText && <span {...previewTarget('intro/introduction')}>{aboutText}</span>}
               {coreSkills ? (
                 <>
                   {aboutText && <><br /><br /></>}
                   <span {...previewTarget('intro/coreSkills')}>Core skills: {coreSkills}</span>
                 </>
               ) : null}
             </p>
          </div>

          {/* Group 3: Actions */}
          <div className="flex flex-col gap-6">
             <div {...portfolioTarget('intro/contact')} className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                {scheduleCallUrl && <a
                  {...portfolioTarget('intro/contact/email')} href={scheduleCallUrl}
                  className="group w-full sm:w-auto min-w-[180px] justify-center px-8 py-4 bg-slate-900 hover:bg-black text-white rounded-xl font-semibold transition-all duration-300 shadow-lg shadow-slate-900/20 hover:shadow-xl hover:shadow-slate-900/30 hover:scale-105 hover:-translate-y-0.5 flex items-center gap-2"
                >
                  <Mail className="w-4 h-4 group-hover:rotate-12 group-hover:scale-110 transition-all duration-300" />
                  Schedule a Call
                </a>}
                {linkedInUrl && <a
                  {...portfolioTarget('intro/contact/linkedin')} href={linkedInUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="group w-full sm:w-auto min-w-[180px] justify-center px-8 py-4 bg-white hover:bg-slate-50 text-slate-900 border-2 border-slate-200 hover:border-blue-300 rounded-xl font-semibold transition-all duration-300 hover:scale-105 hover:-translate-y-0.5 hover:shadow-md flex items-center gap-2"
                >
                  <LinkedInIcon size={16} className="group-hover:scale-110 transition-all duration-300" />
                  View Profile
                </a>}
             </div>

             {resumeLink?.href && (
               <div className="flex flex-col sm:flex-row gap-4 w-full sm:w-auto">
                 <a href={resumeLink.href} download={resumeLink.download || undefined}
                   target={resumeLink.download ? undefined : '_blank'} rel="noopener noreferrer"
                   className="group w-full sm:w-auto min-w-[180px] justify-center px-8 py-4 bg-white hover:bg-slate-50 text-slate-900 border-2 border-slate-200 hover:border-slate-300 rounded-xl font-semibold transition-all duration-300 hover:scale-105 hover:-translate-y-0.5 hover:shadow-md flex items-center gap-2"
                 >
                   <Download className="w-4 h-4 group-hover:translate-y-0.5 transition-transform duration-300" aria-hidden="true" />
                   {resumeLink.label}
                 </a>
               </div>
             )}

             {/* Open to Opportunities Badge - More compelling */}
             {availability && <div {...previewTarget('intro/availability/options')} className="format2-availability-badge inline-flex items-center gap-2.5 px-5 py-2.5 rounded-full bg-gradient-to-r from-emerald-50 to-blue-50 border-2 border-emerald-200 self-start hover:border-emerald-300 transition-all duration-300 shadow-sm">
                <span className="relative w-2.5 h-2.5 rounded-full bg-emerald-500">
                  <span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-75"></span>
                </span>
                <span className="text-xs font-bold text-slate-900 tracking-wide uppercase">Open to {availability}</span>
             </div>}
          </div>

        </div>

        {/* Photo Section - Data-Centric Professional Design */}
        <div className="flex-1 w-full max-w-[600px] flex justify-center items-center relative mt-32 md:mt-10">

          {/* Subtle Dot Grid Background - Data Aesthetic */}
          <div className="absolute inset-0 opacity-[0.15]" style={{
            backgroundImage: 'radial-gradient(circle, #64748b 1px, transparent 1px)',
            backgroundSize: '24px 24px',
            maskImage: 'radial-gradient(ellipse at center, black 40%, transparent 75%)',
            WebkitMaskImage: 'radial-gradient(ellipse at center, black 40%, transparent 75%)'
          }}></div>

          {/* Main Photo Container - Group for hover effects */}
          <div className="relative z-10 flex items-center justify-center group">
            {/* Geometric Accent Shape - Rotated Square (Data Viz Element) */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none -z-10">
              <div className="hero-accent-shape absolute w-[420px] h-[420px] rounded-[3rem] rotate-45 bg-gradient-to-br from-blue-500/10 via-purple-500/10 to-blue-600/10 blur-2xl"></div>
              <div className="absolute w-[380px] h-[380px] rounded-[2.5rem] rotate-12 border-2 border-blue-500/10"></div>
            </div>

            {/* Photo Circle with Gradient Border - Photo Extends Beyond */}
            <div className="relative">
              {/* Animated Gradient Border */}
              <div className="absolute -inset-1 bg-gradient-to-r from-blue-500 via-purple-500 to-blue-600 rounded-full blur-lg opacity-30 group-hover:opacity-50 transition-all duration-500 animate-pulse-slow"></div>

              {/* Photo Frame - Photo extends beyond the frame */}
              <div {...previewTarget('intro/photo/source')} aria-label="Profile photo" className="relative z-10 w-80 h-80 md:w-96 md:h-96 rounded-full bg-white p-2 shadow-2xl transform transition-all duration-500 group-hover:scale-105">
                <div className="w-full h-full rounded-full border-4 border-slate-100 relative">
                  <ProfilePortrait key={hero.photoUrl} src={hero.photoUrl} alt={profilePhotoAlt} initials={logoInitials}
                    width={hero.photoWidth} height={hero.photoHeight} offsetX={hero.photoOffsetX} offsetY={hero.photoOffsetY}
                    rotation={hero.photoRotation} cutout={hero.photoIsCutout} />
                  {/* Subtle overlay gradient on hover only */}
                  <div className="absolute inset-0 bg-gradient-to-t from-blue-900/10 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-full pointer-events-none"></div>
                </div>
              </div>
            </div>

            {/* Floating Stat Badges - Glassmorphic */}
            {/* Badge 1: Top Left - Years of Experience */}
            {hasExperience && (experienceBadge?.value ?? yearsBadgeText) && <div {...portfolioTarget('intro/badges/experience')} className="stat-badge absolute z-20 top-20 left-2 md:-left-20 animate-float" style={{ animationDelay: '0s' }}>
              <div className="format2-stat-badge backdrop-blur-xl bg-white/80 border border-slate-200/50 rounded-2xl px-5 py-3 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-default">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-500 to-blue-600 flex items-center justify-center shadow-md">
                    <span {...previewTarget('intro/badges/experience/value')} className="text-white font-bold text-sm">{experienceBadge?.value ?? yearsBadgeText}</span>
                  </div>
                  <div>
                    <p {...previewTarget('intro/badges/experience/label')} className="text-xs text-slate-500 font-medium">{experienceBadge?.label ?? 'Years'}</p>
                    <p {...previewTarget('intro/badges/experience/detail')} className="text-sm font-bold text-slate-900">{experienceBadge?.detail ?? 'Experience'}</p>
                  </div>
                </div>
              </div>
            </div>}

            {/* Badge 2: Top Right - Projects Delivered */}
            {hasProjects && (projectsBadge?.value ?? projectBadgeDefault.value) && <div {...portfolioTarget('intro/badges/projects')} className="stat-badge absolute z-20 top-32 right-2 lg:-right-12 xl:-right-16 animate-float" style={{ animationDelay: '1s' }}>
              <div className="format2-stat-badge backdrop-blur-xl bg-white/80 border border-slate-200/50 rounded-2xl px-5 py-3 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-default">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-purple-500 to-purple-600 flex items-center justify-center shadow-md">
                    <span {...previewTarget('intro/badges/projects/value')} className="text-white font-bold text-sm">{projectsBadge?.value ?? projectBadgeDefault.value}</span>
                  </div>
                  <div>
                    <p {...previewTarget('intro/badges/projects/label')} className="text-xs text-slate-500 font-medium">{projectsBadge?.label ?? 'Projects'}</p>
                    <p {...previewTarget('intro/badges/projects/detail')} className="text-sm font-bold text-slate-900">{projectsBadge?.detail ?? projectBadgeDefault.detail}</p>
                  </div>
                </div>
              </div>
            </div>}

            {/* Badge 3: Bottom Left - Tech Stack */}
            {(skillsBadge?.label || skillsBadge?.detail) && <div {...portfolioTarget('intro/badges/skills')} className="stat-badge absolute z-20 bottom-12 left-2 md:-left-12 animate-float" style={{ animationDelay: '2s' }}>
              <div className="format2-stat-badge backdrop-blur-xl bg-white/80 border border-slate-200/50 rounded-2xl px-5 py-3 shadow-lg hover:shadow-xl hover:scale-105 transition-all duration-300 cursor-default">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-gradient-to-br from-emerald-500 to-emerald-600 flex items-center justify-center shadow-md">
                    <svg className="w-5 h-5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  </div>
                  <div>
                    <p {...previewTarget('intro/badges/skills/label')} className="text-xs text-slate-500 font-medium">{skillsBadge?.label}</p>
                    <p {...previewTarget('intro/badges/skills/detail')} className="text-sm font-bold text-slate-900">{skillsBadge?.detail}</p>
                  </div>
                </div>
              </div>
            </div>}
          </div>

        </div>
      </section>

      {hasAbout && <PortfolioImpact about={data.about} />}

      {/* Skills Section */}
      {hasCoreSkills && <section id="skills" ref={skillsRef} className="scroll-mt-28 py-24 bg-white relative overflow-hidden">
        <div className="absolute inset-0 bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] bg-[size:24px_24px]"></div>

        <div className="max-w-6xl mx-auto px-6 relative z-10">
          <div className="flex flex-col md:flex-row gap-20 items-center">

            {/* Skills List */}
            <div className="flex-1 w-full space-y-12">
              <div className={`transition-all duration-700 ${skillsVisible ? 'opacity-100 translate-x-0' : 'opacity-0 -translate-x-10'}`}>
                <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
                  <Sparkles className="w-4 h-4 text-slate-600" />
                  <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">Core Competencies</span>
                </div>
                <h2 {...previewTarget('skills')} className="text-3xl font-bold text-slate-900 mb-4 tracking-tight">What I bring to the table</h2>
                {skillsSection?.description && <p {...previewTarget('skills/description')} className="text-slate-600 text-lg leading-relaxed whitespace-pre-line">
                  {skillsSection.description}
                </p>}
              </div>

              {skillsSection.tools.length > 0 && <div {...previewTarget('skills/tools')} className={`group flex items-start gap-5 transition-all duration-700 ${skillsVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'}`}>
                <div className="mt-1 p-2.5 rounded-xl bg-blue-50 text-blue-600 group-hover:bg-blue-600 group-hover:text-white transition-colors duration-300 shadow-sm">
                  <Sparkles size={20} aria-hidden="true" />
                </div>
                <div className="flex-1 border-b border-slate-100 pb-6 group-hover:border-slate-200 transition-colors">
                  {skillsSection.toolsHeading && <h3 {...previewTarget('skills/tools/heading')} className="text-base font-bold text-slate-900 mb-4">{skillsSection.toolsHeading}</h3>}
                  <div className="flex flex-wrap gap-2.5">
                    {skillsSection?.tools.map((skill: string) => (
                      <span key={skill} className="px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 font-medium text-sm hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 transition-all duration-200 shadow-sm">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>}
            </div>

            {/* Radar Chart */}
            {hasRadar && <div className={`flex-1 w-full flex justify-center items-center transition-all duration-1000 delay-300 ${
               skillsVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-95'
            }`}>
               <div {...previewTarget('skills/radar')} className="relative p-8 bg-white/40 backdrop-blur-md rounded-3xl border border-slate-100 shadow-xl w-full max-w-[500px]">
                 <SkillChart axes={skillsSection.axes} />
               </div>
            </div>}
          </div>
        </div>
      </section>}

      {hasRibbon && <PortfolioTechRibbon id={hasCoreSkills ? undefined : 'skills'}
        logos={skillsSection.logos} heading={skillsSection.ribbonHeading} subtitle={skillsSection.ribbonSubtitle} />}

      {/* What Makes Me Different Section */}
      {hasApproach && <section id="approach" className="format2-section-differentiator scroll-mt-28 py-24 relative overflow-hidden">
        {/* Subtle Grid Background */}
        <div className="format2-section-grid absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:48px_48px] opacity-40"></div>

        <div className="max-w-6xl mx-auto px-6 relative z-10">
          {/* Header */}
          <div {...portfolioTarget('approach')} className="text-center mb-16">
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
              <Sparkles className="w-4 h-4 text-slate-600" />
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">What Makes Me Different</span>
            </div>
            {approach.headline && <h2 {...previewTarget('approach/headline')} className="text-4xl md:text-5xl font-bold text-slate-900 mb-4 tracking-tight">
              {approach.headline}
            </h2>}
            {approach.subtext && <p {...previewTarget('approach/subtext')} className="text-2xl text-slate-600 font-medium whitespace-pre-line">
              {approach.subtext}
            </p>}
          </div>

          {/* 3 Cards */}
          {approach.cards.length > 0 && <div className="grid md:grid-cols-3 gap-6 mb-20">
            {approach.cards.map(card => {
              const { Icon, color, tint, ink } = approachIcons[card.icon] ?? approachIcons.database;
              const target = `approach/${card.id}`;
              return <article key={card.id} className="impact-card approach-card bg-white rounded-2xl p-8"
                {...portfolioTarget(target)}
                style={{ '--impact-accent': color, '--impact-tint': tint, '--impact-ink': ink }}>
                <div {...previewTarget(`${target}/icon`)} className="approach-card-icon w-12 h-12 rounded-xl flex items-center justify-center mb-4" aria-label="Card icon">
                  <Icon size={24} aria-hidden="true" />
                </div>
                <h3 {...previewTarget(`${target}/title`)} className="impact-card-title text-xl font-bold text-slate-900 mb-3">{card.title}</h3>
                <p {...previewTarget(`${target}/body`)} className="impact-card-body text-slate-600 leading-relaxed">{card.body}</p>
              </article>;
            })}
          </div>}

          {approach.steps.length > 0 && <div className="bg-white rounded-2xl p-10 border border-slate-200 mb-12">
            <h3 {...previewTarget('approach/steps')} className="text-2xl font-bold text-slate-900 mb-8 text-center">My Approach</h3>
            <div className="flex flex-col md:flex-row items-center justify-center gap-4 md:gap-6">
              {approach.steps.map((step: { index: number; title: string; body: string }, position: number) => {
                const target = 'approach/steps/' + step.index;
                return <React.Fragment key={step.index}>
                  {position > 0 && <ArrowRight aria-hidden="true" className="w-6 h-6 text-slate-400 hidden md:block shrink-0 mt-[-80px]" />}
                  <div {...portfolioTarget(target)} className="text-center flex-1">
                    <div className={'w-12 h-12 rounded-full border-2 flex items-center justify-center mx-auto mb-4 font-bold text-lg ' + STEP_COLORS[step.index]}>
                      {position + 1}
                    </div>
                    {step.title && <h4 {...previewTarget(target + '/title')} className="font-bold text-slate-900 mb-2">{step.title}</h4>}
                    {step.body && <p {...previewTarget(target + '/body')} className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">{step.body}</p>}
                  </div>
                </React.Fragment>;
              })}
            </div>
          </div>}

          {/* Quote */}
          {approach.quote && <div className="text-center">
            <p {...previewTarget('approach/quote')} className="text-2xl md:text-3xl font-medium text-slate-700 italic leading-relaxed max-w-4xl mx-auto whitespace-pre-line">
              &ldquo;{approach.quote}&rdquo;
            </p>
          </div>}
        </div>
      </section>}

      {/* Experience Section - Flowing Path Design */}
      {hasExperience && <section id="experience" ref={experienceRef} className="format2-section-experience scroll-mt-28 py-24 relative overflow-hidden">
        {/* Subtle Background Grid */}
        <div className="format2-section-grid absolute inset-0 bg-[linear-gradient(to_right,#8080800a_1px,transparent_1px),linear-gradient(to_bottom,#8080800a_1px,transparent_1px)] bg-[size:64px_64px]"></div>

        <div className="max-w-6xl mx-auto px-6 relative">
          {/* Header */}
          <div className={`text-center mb-20 transition-all duration-700 ${experienceVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'}`}>
            <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-slate-100 border border-slate-200 mb-4">
              <Server className="w-4 h-4 text-slate-600" />
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wide">Experience</span>
            </div>
            <h2 {...previewTarget('experience')} className="text-4xl md:text-5xl font-bold text-slate-900 mb-3">Professional Journey</h2>
            <p className="text-slate-500 text-lg">Follow the path of excellence</p>
          </div>

          {/* Journey Path Container - Overflow to extend beyond section */}
          <div className="relative max-w-5xl mx-auto overflow-visible">

            {/* Flowing SVG Path - Desktop - stretches with the experience list height */}
            <svg className="hidden md:block absolute pointer-events-none inset-x-0 top-0 h-full w-full" viewBox="0 0 100 100" preserveAspectRatio="none" style={{ zIndex: 0 }}>
              <defs>
                {/* Gradient for fading path at top and bottom - fade earlier at top to stay below subtitle */}
                <linearGradient id="pathFade" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor="#93c5fd" stopOpacity="0" />
                  <stop offset="32%" stopColor="#93c5fd" stopOpacity="1" />
                  <stop offset="85%" stopColor="#93c5fd" stopOpacity="1" />
                  <stop offset="100%" stopColor="#93c5fd" stopOpacity="0" />
                </linearGradient>
              </defs>

              {/* Extended Blue Path with Smooth S-Curve */}
              <path
                d="M 50 0 C 50 20, 60 30, 55 50 C 50 70, 45 80, 50 100"
                stroke="url(#pathFade)"
                strokeWidth="1.2"
                fill="none"
                strokeLinecap="round"
                className={`transition-all duration-1000 ${experienceVisible ? 'opacity-100' : 'opacity-0'}`}
              />

              {/* White Dotted Line Moving Inside - Bottom to Top */}
              <path
                d="M 50 0 C 50 20, 60 30, 55 50 C 50 70, 45 80, 50 100"
                stroke="#ffffff"
                strokeWidth="0.25"
                fill="none"
                strokeLinecap="round"
                strokeDasharray="2 4"
                className={`transition-all duration-1000 ${experienceVisible ? 'opacity-100' : 'opacity-0'}`}
                style={{
                  animation: experienceVisible ? 'moveDotsUp 1.8s linear infinite' : 'none'
                }}
              />
            </svg>

            {/* Mobile Line */}
            <div className="md:hidden absolute left-6 top-0 bottom-0 w-[3px] bg-gradient-to-b from-blue-200 via-blue-400 to-blue-200 rounded-full overflow-hidden">
              {/* Animated gradient flowing up */}
              <div className={`absolute inset-0 bg-gradient-to-t from-transparent via-blue-500 to-transparent h-[40%] ${experienceVisible ? 'animate-beam-up' : ''}`}></div>
            </div>

            {/* Experience Items */}
            <div className="space-y-0 relative" style={{ zIndex: 1 }}>
              {profileExperience.map((job: any, idx: number) => {
                const isEven = idx % 2 === 0;
                const durationLabel = calculateDuration(job.period);
                const target = `experience/${job.id}`;

                return (
                  <div
                    key={job.id}
                    {...portfolioTarget(target)}
                    style={{ transitionDelay: `${idx * 200}ms` }}
                    className={`relative pb-16 last:pb-0 transition-all duration-700 ${experienceVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-10'}`}
                  >
                    {/* Desktop Layout - Alternating; card height follows all resume bullets */}
                    <div className={`hidden md:grid grid-cols-2 gap-12 items-start`}>

                      {/* Content Card */}
                      <div className={`${isEven ? 'text-left' : 'text-left col-start-2 ml-8'}`}>
                        {/* Period Badge */}
                        {job.period && <div {...previewTarget(`${target}/dates`)} className="format2-period-badge inline-flex items-center gap-2 px-4 py-1.5 mb-4 rounded-full bg-blue-50 border border-blue-100">
                          <div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>
                          <span className="text-xs font-semibold text-blue-700 tracking-wide">{job.period}</span>
                        </div>}

                        {/* Card */}
                        <div className="group bg-white rounded-2xl border border-slate-200 p-6 shadow-md hover:shadow-2xl hover:border-blue-300 transition-all duration-300 relative h-auto">
                          {/* Connecting Line to Path — pinned to header so it stays aligned as cards grow */}
                          <div className={`hidden md:block absolute top-8 ${isEven ? '-right-12 left-full' : '-left-12 right-full'} w-12 h-[2px] bg-gradient-to-r ${isEven ? 'from-slate-200 to-transparent' : 'from-transparent to-slate-200'}`}></div>

                          <div className="mb-4">
                            <h3 {...previewTarget(`${target}/title`)} className="text-xl font-bold text-slate-900 mb-1 group-hover:text-blue-600 transition-colors">
                              {job.role}
                            </h3>
                            {(job.company || job.location) && <div className="flex items-center gap-2 text-slate-600 text-sm">
                              {job.company && <span {...previewTarget(`${target}/company`)} className="font-medium">{job.company}</span>}
                              {job.company && job.location && <span className="text-slate-400">•</span>}
                              {job.location && <span {...previewTarget(`${target}/location`)} className="text-slate-500">{job.location}</span>}
                            </div>}
                            {durationLabel ? (
                              <div className="mt-1 text-xs text-slate-500">{durationLabel}</div>
                            ) : null}
                          </div>

                          <ul {...previewTarget(`${target}/body`)} className="space-y-2.5">
                            {(job.achievements || []).map((achievement, i) => (
                              <li key={i} className="flex items-start gap-2.5 text-slate-700 text-sm leading-relaxed">
                                <div className="mt-2 w-1 h-1 rounded-full bg-blue-400 shrink-0"></div>
                                <span>{renderInlineBold(achievement)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>

                    </div>

                    {/* Mobile Layout */}
                    <div className="md:hidden flex gap-6">
                      <div className="relative flex flex-col items-center shrink-0">
                        <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 shadow-lg flex items-center justify-center z-10">
                          <div className="w-2 h-2 rounded-full bg-white"></div>
                        </div>
                      </div>

                      <div className="flex-1 pb-2">
                        {job.period && <div {...previewTarget(`${target}/dates`)} className="format2-period-badge inline-flex items-center gap-2 px-3 py-1 mb-3 rounded-full bg-blue-50 border border-blue-100">
                          <div className="w-1.5 h-1.5 rounded-full bg-blue-500"></div>
                          <span className="text-xs font-semibold text-blue-700">{job.period}</span>
                        </div>}

                        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-sm hover:shadow-lg transition-shadow">
                          <div className="mb-3">
                            <h3 {...previewTarget(`${target}/title`)} className="text-lg font-bold text-slate-900 mb-1">{job.role}</h3>
                            {(job.company || job.location) && <div className="text-slate-600 text-sm">
                              {job.company && <span {...previewTarget(`${target}/company`)} className="font-medium">{job.company}</span>}
                              {job.company && job.location && <span className="text-slate-400 mx-1">•</span>}
                              {job.location && <span {...previewTarget(`${target}/location`)} className="text-slate-500">{job.location}</span>}
                            </div>}
                            {durationLabel ? (
                              <div className="mt-1 text-xs text-slate-500">{durationLabel}</div>
                            ) : null}
                          </div>

                          <ul {...previewTarget(`${target}/body`)} className="space-y-2">
                            {(job.achievements || []).map((achievement, i) => (
                              <li key={i} className="flex items-start gap-2 text-slate-700 text-sm leading-relaxed">
                                <div className="mt-2 w-1 h-1 rounded-full bg-blue-400 shrink-0"></div>
                                <span>{renderInlineBold(achievement)}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>}

      {hasProjects && <PortfolioProjects section={data.projectsSection} />}

      {/* Scroll To Top Button */}
      <button
        id="scroll-to-top-btn"
        type="button"
        aria-label="Scroll to top"
        onClick={scrollToTop}
        className={`fixed bottom-7 right-7 z-40 w-12 h-12 bg-white border border-slate-200 rounded-full shadow-lg flex items-center justify-center text-slate-600 hover:text-blue-600 hover:border-blue-200 transition-all duration-500 transform ${
          showScrollTop ? 'translate-y-0 opacity-100' : 'translate-y-10 opacity-0 pointer-events-none'
        }`}
      >
        <ArrowUp className="w-5 h-5" />
      </button>

    </main>
  );
};

export default App;
