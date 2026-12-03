"use client";

import { useMemberPortalContext } from "@/components/member/MemberPortalContext";
import type {
  MemberRealtimeContextValue,
  MemberProfileData,
  MemberPrayerItem,
  MemberAnnouncementItem,
  MemberEventItem,
  MemberEventRegistrationItem,
  MemberVolunteerItem,
  MemberDonationItem,
  PrayerCategory,
  PrayerStatus,
  ToastType,
} from "@/components/member/MemberPortalContext";

export type {
  MemberRealtimeContextValue,
  MemberProfileData,
  MemberPrayerItem,
  MemberAnnouncementItem,
  MemberEventItem,
  MemberEventRegistrationItem,
  MemberVolunteerItem,
  MemberDonationItem,
  PrayerCategory,
  PrayerStatus,
  ToastType,
};

/**
 * Unified client real-time state hook for the Member Portal.
 * Provides SSE live updates, automatic reconnect, visibility-aware refresh,
 * optimistic UI mutations with automatic rollback on error, double-submit guards,
 * and toast notifications.
 */
export function useMemberRealtime(): MemberRealtimeContextValue {
  const ctx = useMemberPortalContext();
  if (!ctx) {
    throw new Error(
      "useMemberRealtime must be used inside <MemberPortalProvider> (/member/* layout)"
    );
  }
  return ctx;
}
