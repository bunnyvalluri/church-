"use client";

import React, { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import { Heart, Users, ChevronLeft, ChevronRight, Calendar, Loader2, Image as ImageIcon, Maximize2, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { translations } from "@/lib/translations";

interface MediaItem {
  id: string;
  title: string | null;
  url: string;
  type: string;
}

interface Project {
  id: string;
  title: string;
  description: string;
  details: string;
  imageUrl: string | null;
  targetAmount: number | null;
  raisedAmount: number;
  status: string;
  createdAt: string;
  media: MediaItem[];
  _count: { volunteers: number };
}

// Encode a URL path so parentheses and spaces are safe for browsers
function encodeSrc(src: string | null | undefined): string {
  if (!src) return "";
  if (
    src.startsWith("http://") ||
    src.startsWith("https://") ||
    src.startsWith("//") ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  ) {
    return src;
  }
  try {
    const [path, ...queryAndHash] = src.split(/(?=[?#])/);
    const encodedPath = path
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return [encodedPath, ...queryAndHash].join("");
  } catch {
    return src;
  }
}

import { getNgoPresetById } from "@/lib/ngoPresets";

/** Next/Image wrapper with React-state fallback recovery and dynamic URL safety. */
function SafeNextImage({
  src,
  fallbackSrc,
  alt,
  fill = false,
  width,
  height,
  sizes,
  priority = false,
  className,
  ariaHidden,
}: {
  src: string;
  fallbackSrc: string;
  alt: string;
  fill?: boolean;
  width?: number;
  height?: number;
  sizes?: string;
  priority?: boolean;
  className?: string;
  ariaHidden?: boolean;
}) {
  const [imgSrc, setImgSrc] = useState(src);

  useEffect(() => {
    setImgSrc(src);
  }, [src]);

  const isRemoteUnknown =
    imgSrc.startsWith("http") &&
    !imgSrc.includes("res.cloudinary.com") &&
    !imgSrc.includes("firebasestorage.googleapis.com") &&
    !imgSrc.includes("images.unsplash.com") &&
    !imgSrc.includes("lh3.googleusercontent.com");

  return (
    <Image
      src={imgSrc || fallbackSrc}
      alt={alt}
      fill={fill}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      sizes={sizes}
      priority={priority}
      unoptimized={isRemoteUnknown}
      aria-hidden={ariaHidden}
      className={className}
      onError={() => {
        if (imgSrc !== fallbackSrc) {
          setImgSrc(fallbackSrc);
        }
      }}
    />
  );
}

export default function NgoProjectDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const { t } = useLanguage();
  const [mounted, setMounted] = useState(false);
  const [project, setProject] = useState<Project | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState("");
  const [activeLightboxIndex, setActiveLightboxIndex] = useState<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const handlePrevImage = useCallback(() => {
    setActiveLightboxIndex((prev) =>
      prev !== null && project?.media && project.media.length > 0
        ? (prev - 1 + project.media.length) % project.media.length
        : null
    );
  }, [project?.media]);

  const handleNextImage = useCallback(() => {
    setActiveLightboxIndex((prev) =>
      prev !== null && project?.media && project.media.length > 0
        ? (prev + 1) % project.media.length
        : null
    );
  }, [project?.media]);

  // Keyboard navigation, body scroll lock, and floating widget suppression when lightbox is open
  useEffect(() => {
    if (activeLightboxIndex === null) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    document.documentElement.setAttribute("data-gallery-lightbox-open", "true");

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setActiveLightboxIndex(null);
      } else if (e.key === "ArrowLeft") {
        handlePrevImage();
      } else if (e.key === "ArrowRight") {
        handleNextImage();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.documentElement.removeAttribute("data-gallery-lightbox-open");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [activeLightboxIndex, handlePrevImage, handleNextImage]);

  // Preload adjacent campaign photos for instant swipe/arrow navigation
  useEffect(() => {
    if (activeLightboxIndex === null || !project?.media || project.media.length < 2) return;
    const nextUrl = project.media[(activeLightboxIndex + 1) % project.media.length]?.url;
    const prevUrl = project.media[(activeLightboxIndex - 1 + project.media.length) % project.media.length]?.url;
    [nextUrl, prevUrl].forEach((url) => {
      if (url && typeof window !== "undefined") {
        const img = new window.Image();
        img.src = encodeSrc(url);
      }
    });
  }, [activeLightboxIndex, project?.media]);

  const ngoT = t?.ngo || {};
  const projectsPage = ngoT.projectsPage || {};

  useEffect(() => {
    async function loadProjectDetails() {
      // 1. Instant check for preset initiatives (zero latency, instant paint)
      const staticPreset = getNgoPresetById(params.id);
      if (staticPreset) {
        setProject(staticPreset);
        setLoading(false);
        return;
      }

      // 2. Fetch dynamic projects from API
      try {
        const res = await fetch(`/api/ngo/projects/${params.id}`);
        const data = await res.json();
        if (res.ok && data.success && data.project) {
          setProject(data.project);
        } else {
          // Double check fallback presets
          const fallback = getNgoPresetById(params.id);
          if (fallback) {
            setProject(fallback);
          } else {
            setErrorMsg(data.error || "Project details not found.");
          }
        }
      } catch (err: any) {
        console.error(err);
        const fallback = getNgoPresetById(params.id);
        if (fallback) {
          setProject(fallback);
        } else {
          setErrorMsg("Failed to load project details.");
        }
      } finally {
        setLoading(false);
      }
    }

    loadProjectDetails();
  }, [params.id]);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-purple-500" />
      </div>
    );
  }

  if (errorMsg || !project) {
    return (
      <div className="min-h-[50vh] flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-md">
          <h2 className="text-2xl font-bold text-red-500 dark:text-red-400">Error Occurred</h2>
          <p className="text-slate-600 dark:text-slate-400 text-sm leading-relaxed">{errorMsg || "The project detail page could not load."}</p>
          <Link
            href="/ngo/projects"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-white/5 rounded-xl text-xs text-slate-700 dark:text-white font-bold transition-all shadow-sm active:scale-95"
          >
            <ChevronLeft className="w-4 h-4" /> {ngoT.projectsPage.backToProjects}
          </Link>
        </div>
      </div>
    );
  }

  const target = project.targetAmount || 0;
  const raised = project.raisedAmount || 0;
  const percent = target > 0 ? Math.min(Math.round((raised / target) * 100), 100) : 0;

  return (
    <div className="py-12 sm:py-16">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-10 text-left">
        
        {/* Back Link */}
        <Link
          href="/ngo/projects"
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white transition-colors font-medium"
        >
          <ChevronLeft className="w-4 h-4" />
          <span>{ngoT.projectsPage.backToProjects}</span>
        </Link>

        {/* Title */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="bg-purple-500/10 border border-purple-500/30 text-purple-600 dark:text-purple-300 text-[10px] font-mono uppercase px-2.5 py-1 rounded-full font-bold">
              {project.status}
            </span>
            <span className="text-slate-500 dark:text-slate-400 text-xs flex items-center gap-1">
              <Calendar className="w-3.5 h-3.5" />
              {new Date(project.createdAt).toLocaleDateString("en-US", {
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
            {project.title}
          </h1>
        </div>

        {/* Banner Cover Image */}
        {project.imageUrl && (
          <div className="relative aspect-video rounded-3xl overflow-hidden border border-slate-200 dark:border-white/10 shadow-2xl bg-slate-950">
            <SafeNextImage
              src={encodeSrc(project.imageUrl)}
              fallbackSrc={
                project.title.toLowerCase().includes("bethany")
                  ? "/bethany_ashramam_care_image.png"
                  : project.title.toLowerCase().includes("disabled")
                  ? "/home_for_disabled_rehab_care.png"
                  : "/gandhi_hospital_support_image.png"
              }
              alt={project.title}
              fill
              priority
              sizes="(max-width: 896px) 100vw, 896px"
              className="object-cover"
            />
          </div>
        )}

        {/* Action & Verification Card (No fake numbers) */}
        {target > 0 ? (
          <div className="grid md:grid-cols-3 gap-6 bg-white/80 dark:bg-slate-900 border border-slate-200 dark:border-white/5 p-6 rounded-3xl backdrop-blur-sm shadow-sm">
            <div className="md:col-span-2 space-y-3 flex flex-col justify-center">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-500 dark:text-slate-400">{ngoT.projectsPage.fundsProgress}</span>
                <span className="text-purple-600 dark:text-purple-300 font-bold">{percent}% {ngoT.projectsPage.completeLabel}</span>
              </div>
              <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-red-500 to-purple-600 rounded-full"
                  style={{ width: `${percent}%` }}
                />
              </div>
              <div className="flex justify-between text-xs">
                <div>
                  <span className="text-slate-900 dark:text-white font-black text-sm">₹{raised.toLocaleString("en-IN")}</span>
                  <span className="text-slate-500 dark:text-slate-400 text-xs"> {ngoT.projectsPage.raised}</span>
                </div>
                <div className="text-slate-500 dark:text-slate-400 text-xs">
                  {ngoT.projectsPage.goalTarget} <span className="text-slate-900 dark:text-white font-bold">₹{target.toLocaleString("en-IN")}</span>
                </div>
              </div>
            </div>

            <div className="flex md:flex-col gap-3 justify-center border-t md:border-t-0 md:border-l border-slate-200 dark:border-white/5 pt-4 md:pt-0 md:pl-6">
              <Link
                href={`/ngo/donations?project=${project.id}`}
                className="flex-1 py-3 bg-red-500 hover:bg-red-600 text-white font-bold text-center rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm hover:shadow-md active:scale-95"
              >
                <Heart className="w-3.5 h-3.5 fill-current" />
                {ngoT.projectsPage.supportCause}
              </Link>
              <Link
                href={`/ngo/volunteers?project=${project.id}`}
                className="flex-1 py-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/5 font-bold text-center rounded-xl text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm active:scale-95"
              >
                <Users className="w-3.5 h-3.5" />
                {ngoT.projectsPage.applyServe}
              </Link>
            </div>
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6 bg-gradient-to-r from-purple-500/10 via-pink-500/5 to-slate-100/50 dark:from-slate-900/90 dark:via-purple-950/20 dark:to-slate-900/90 border border-slate-200/90 dark:border-white/10 p-6 sm:p-8 rounded-3xl shadow-sm">
            <div className="space-y-1.5 text-left max-w-lg">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Verified Humanitarian Care Initiative</span>
              </div>
              <h4 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white">
                Direct Field Relief & Care Sponsorship
              </h4>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                100% of your contributions go directly to patient care, critical equipment, nutrition, and essential provisions under KCM NGO Society (80G Tax-Deductible).
              </p>
            </div>

            <div className="flex flex-wrap sm:flex-nowrap gap-3 w-full sm:w-auto">
              <Link
                href={`/ngo/donations?project=${project.id}`}
                className="flex-1 sm:flex-none px-6 py-3 bg-gradient-to-r from-red-500 via-pink-600 to-purple-600 hover:from-red-600 hover:to-purple-700 text-white font-bold text-center rounded-xl text-xs transition-all shadow-md shadow-purple-500/20 flex items-center justify-center gap-2 hover:scale-105 active:scale-95 whitespace-nowrap"
              >
                <Heart className="w-4 h-4 fill-current" />
                <span>{ngoT.projectsPage.supportCause || "Support This Initiative"}</span>
              </Link>
              <Link
                href={`/ngo/volunteers?project=${project.id}`}
                className="flex-1 sm:flex-none px-5 py-3 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-200 dark:border-white/10 font-bold text-center rounded-xl text-xs transition-all flex items-center justify-center gap-2 active:scale-95 whitespace-nowrap"
              >
                <Users className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                <span>{ngoT.projectsPage.applyServe || "Volunteer"}</span>
              </Link>
            </div>
          </div>
        )}

        {/* Details Story */}
        <div className="space-y-4">
          <h3 className="text-xl font-bold text-slate-900 dark:text-white">{ngoT.projectsPage.overview}</h3>
          <div className="text-slate-600 dark:text-slate-300 text-sm sm:text-base leading-relaxed space-y-4">
            <p>{project.description}</p>
            <p className="whitespace-pre-line bg-white/60 dark:bg-slate-900/30 p-6 rounded-2xl border border-slate-200 dark:border-white/5 leading-loose">
              {project.details}
            </p>
          </div>
        </div>

        {/* Associated Media */}
        {project.media && project.media.length > 0 && (
          <div className="space-y-6 pt-6 border-t border-slate-200 dark:border-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ImageIcon className="w-5 h-5 text-purple-600 dark:text-purple-400" />
                {ngoT.projectsPage.mediaLog}
              </h3>
              <span className="text-xs font-mono text-purple-600 dark:text-purple-400 bg-purple-500/10 border border-purple-500/20 px-3 py-1 rounded-full font-semibold">
                {project.media.length} items • Click any image to view in full size
              </span>
            </div>
            
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-5">
              {project.media.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveLightboxIndex(idx)}
                  aria-label={item.title ? `Open ${item.title} in fullscreen viewer` : `Open campaign image ${idx + 1} in fullscreen viewer`}
                  className="relative aspect-[4/3] w-full text-left rounded-2xl overflow-hidden border border-slate-200/90 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 group shadow-md hover:shadow-2xl hover:border-purple-500/50 transition-all duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  title="Click to view full image"
                >
                  {/* Foreground image - fills the frame cleanly with NO black side bars! */}
                  <SafeNextImage
                    src={encodeSrc(item.url)}
                    fallbackSrc="/gandhi_hospital_support_image.png"
                    alt={item.title || "Campaign media"}
                    fill
                    sizes="(max-width: 640px) 100vw, (max-width: 768px) 50vw, 33vw"
                    className="object-cover group-hover:scale-105 transition-transform duration-500"
                  />

                  {/* Expand icon pill on hover / subtle cue on touch devices */}
                  <div className="absolute top-2.5 right-2.5 z-20 px-2.5 py-1 rounded-full bg-slate-950/80 backdrop-blur-md border border-white/20 text-white text-[10px] font-semibold flex items-center gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity shadow-lg">
                    <Maximize2 className="w-3 h-3" />
                    <span>Expand</span>
                  </div>

                  {/* Caption overlay */}
                  {item.title && (
                    <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-slate-950 via-slate-950/70 to-transparent p-3 pt-6 pointer-events-none">
                      <p className="text-xs font-semibold text-white truncate drop-shadow-sm">{item.title}</p>
                    </div>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Fullscreen Viewport-Locked Lightbox Modal via React Portal */}
        {mounted &&
          typeof document !== "undefined" &&
          activeLightboxIndex !== null &&
          project.media &&
          project.media[activeLightboxIndex] &&
          createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-label={project.media[activeLightboxIndex].title || "Campaign media lightbox"}
              data-lightbox-modal="true"
              className="fixed inset-0 z-[9999] h-dvh w-screen overflow-hidden flex flex-col justify-between bg-black/95 select-none"
              onClick={() => setActiveLightboxIndex(null)}
            >
              {/* Ambient Blurred Backdrop from image itself */}
              <SafeNextImage
                src={encodeSrc(project.media[activeLightboxIndex].url)}
                fallbackSrc="/gandhi_hospital_support_image.png"
                alt=""
                ariaHidden={true}
                fill
                sizes="100vw"
                className="object-cover blur-3xl opacity-25 scale-125 pointer-events-none select-none"
              />
              <div className="absolute inset-0 bg-black/55 pointer-events-none" />

              {/* Pinned Top Bar: Counter + Title + Close Button */}
              <div
                className="relative w-full shrink-0 p-4 flex items-center justify-between gap-3 text-white z-20 bg-gradient-to-b from-black/70 to-transparent"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="min-w-0 flex-1 text-xs sm:text-sm font-medium text-slate-200 truncate">
                  <span className="font-bold text-white">{activeLightboxIndex + 1}</span> of{" "}
                  <span className="text-slate-300">{project.media.length}</span>
                  {project.media[activeLightboxIndex].title && (
                    <span className="ml-2 text-white font-semibold">
                      • {project.media[activeLightboxIndex].title}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveLightboxIndex(null)}
                  aria-label="Close image viewer"
                  className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-full bg-white/15 hover:bg-white/25 border border-white/25 flex items-center justify-center text-white transition-all cursor-pointer shadow-lg active:scale-95"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Centered Image Stage with Left/Right Navigation & Touch Swipe */}
              <div
                className="relative flex-1 min-h-0 flex items-center justify-center w-full px-2 sm:px-4 z-10 overflow-hidden touch-pan-y"
                onClick={(e) => e.stopPropagation()}
                onTouchStart={(e) => {
                  const touch = e.touches[0];
                  if (touch) {
                    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
                  }
                }}
                onTouchEnd={(e) => {
                  const start = touchStartRef.current;
                  touchStartRef.current = null;
                  const touch = e.changedTouches[0];
                  if (!start || !touch || project.media.length < 2) return;
                  const dx = touch.clientX - start.x;
                  const dy = touch.clientY - start.y;
                  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
                    if (dx < 0) {
                      handleNextImage();
                    } else {
                      handlePrevImage();
                    }
                  }
                }}
              >
                {/* Previous Button */}
                {project.media.length > 1 && (
                  <button
                    type="button"
                    onClick={handlePrevImage}
                    aria-label="Previous image"
                    className="absolute left-4 z-20 w-10 h-10 rounded-full bg-white/15 backdrop-blur-md text-white hover:bg-white/25 border border-white/20 flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-xl cursor-pointer"
                  >
                    <ChevronLeft className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                )}

                {/* Centered Constrained Image */}
                <SafeNextImage
                  src={encodeSrc(project.media[activeLightboxIndex].url)}
                  fallbackSrc="/gandhi_hospital_support_image.png"
                  alt={project.media[activeLightboxIndex].title || "Campaign media"}
                  width={1600}
                  height={1200}
                  sizes="92vw"
                  priority
                  className="max-h-[75dvh] max-w-[92vw] w-auto h-auto object-contain rounded-xl sm:rounded-2xl shadow-2xl transition-all select-none border border-white/15"
                />

                {/* Next Button */}
                {project.media.length > 1 && (
                  <button
                    type="button"
                    onClick={handleNextImage}
                    aria-label="Next image"
                    className="absolute right-4 z-20 w-10 h-10 rounded-full bg-white/15 backdrop-blur-md text-white hover:bg-white/25 border border-white/20 flex items-center justify-center transition-all hover:scale-105 active:scale-95 shadow-xl cursor-pointer"
                  >
                    <ChevronRight className="w-5 h-5 sm:w-6 sm:h-6" />
                  </button>
                )}
              </div>

              {/* Pinned Bottom Bar: Caption & Navigation Hint */}
              <div
                className="relative w-full shrink-0 p-4 text-center text-xs sm:text-sm text-slate-200 z-20 bg-gradient-to-t from-black/75 to-transparent"
                onClick={(e) => e.stopPropagation()}
              >
                {project.media[activeLightboxIndex].title && (
                  <p className="font-semibold text-white drop-shadow-md line-clamp-2">
                    {project.media[activeLightboxIndex].title}
                  </p>
                )}
                <p className="text-[11px] text-slate-300 mt-1">
                  Swipe or use Left / Right arrow keys to navigate • Esc to close
                </p>
              </div>
            </div>,
            document.body
          )}

      </div>
    </div>
  );
}
