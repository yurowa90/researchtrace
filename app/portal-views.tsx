"use client";

// Compatibility exports for existing portals. New feature code imports its
// own module from app/portal directly.
export { PortalSkeleton, PortalError, PendingAccess } from "@/app/portal/shared";
export { Overview } from "@/app/portal/overview";
export { StudentsView, StudentProfileSheet } from "@/app/portal/students";
export { ActivitiesView, ReviewsView } from "@/app/portal/activities";
export { ThreadsView, SettingsView } from "@/app/portal/threads-settings";
export { ClassDialog, SubjectDialog, StudentDialog } from "@/app/portal/classroom-dialogs";
export { ActivityDialog, ThreadDialog, ReviewDialog } from "@/app/portal/activity-dialogs";
