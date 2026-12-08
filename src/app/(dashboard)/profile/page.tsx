"use client";

import { PageShell } from "@/components/layout/PageShell";
import { BackLink } from "@/components/ui/page-header";
import { PageTitle } from "@/components/layout/PageTitle";
import { AccountCard } from "@/components/profile/AccountCard";
import { AccordionGroup } from "@/components/ui/accordion";
import { Alert } from "@/components/ui/alert";
import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { compressAvatarImage } from "@/lib/compress-image";
import { Button } from "@/components/ui/button";
import { BusinessLogoField } from "@/components/BusinessLogoField";
import { PlanCard } from "@/components/PlanCard";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Camera, User } from "lucide-react";
import { PasswordCard } from "@/components/profile/PasswordCard";
import { TelegramCard } from "@/components/profile/TelegramCard";
import { HomePlaceCard } from "@/components/profile/HomePlaceCard";
import { SharingCard } from "@/components/profile/SharingCard";
import { NotificationsCard } from "@/components/profile/NotificationsCard";
import { AppLockCard } from "@/components/profile/AppLockCard";
import { DisplayCard } from "@/components/profile/DisplayCard";
import { YourDataCard } from "@/components/profile/YourDataCard";
import { CommunityCard } from "@/components/profile/CommunityCard";
import { EntryCardLink } from "@/components/profile/EntryCardLink";
import { EmailCard } from "@/components/profile/EmailCard";
import { BadgeChip } from "@/components/profile/BadgeChip";
import { RecommendCard } from "@/components/profile/RecommendCard";

interface Profile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  full_name: string | null;
  title: string | null;
  company_name: string | null;
  email: string | null;
  avatar_url: string | null;
}

export default function ProfilePage() {
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [title, setTitle] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [email, setEmail] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      const { data: profileData } = await supabase
        .from("profiles")
        .select("id, first_name, last_name, full_name, title, company_name, email, avatar_url")
        .eq("id", user.id)
        .single();

      if (profileData) {
        setProfile(profileData);
        setFirstName(profileData.first_name || "");
        setLastName(profileData.last_name || "");
        setTitle(profileData.title || "");
        setCompanyName(profileData.company_name || "");
        setEmail(profileData.email || user.email || "");
        setAvatarUrl(profileData.avatar_url);
      } else {
        setEmail(user.email || "");
      }
    }
    load();
  }, [supabase]);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    setError(null);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Shrink and compress before upload so we never store a multi-megabyte original
      let processed: File;
      try {
        processed = await compressAvatarImage(file);
      } catch (compressErr) {
        // Formats the browser cannot decode (e.g. HEIC on some browsers): only allow small originals
        if (file.size > 500 * 1024) {
          throw new Error(
            compressErr instanceof Error && compressErr.message.startsWith("Please")
              ? compressErr.message
              : "This image format could not be processed. Please choose a JPG, PNG or WebP photo."
          );
        }
        processed = file;
      }

      const ext = processed.type === "image/jpeg" ? "jpg" : processed.name.split(".").pop() || "jpg";
      const filePath = `${user.id}/avatar.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(filePath, processed, {
          cacheControl: "3600",
          upsert: true,
          contentType: processed.type || undefined,
        });

      if (uploadError) throw uploadError;

      // Best effort: remove older full-size copies saved under other extensions
      const stale = ["png", "jpeg", "webp", "heic", "gif"]
        .map((x) => `${user.id}/avatar.${x}`)
        .filter((x) => x !== filePath);
      supabase.storage.from("avatars").remove(stale).catch(() => {});

      const {
        data: { publicUrl },
      } = supabase.storage.from("avatars").getPublicUrl(filePath);

      const urlWithTs = `${publicUrl}?t=${Date.now()}`;

      const { error: updateError } = await supabase
        .from("profiles")
        .upsert({
          id: user.id,
          avatar_url: urlWithTs,
          updated_at: new Date().toISOString(),
        });

      if (updateError) throw updateError;

      setAvatarUrl(urlWithTs);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to upload avatar";
      setError(message);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSaved(false);

    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const fullName = [firstName, lastName].filter(Boolean).join(" ").trim() || null;

      const { error: updateError } = await supabase.from("profiles").upsert({
        id: user.id,
        first_name: firstName || null,
        last_name: lastName || null,
        full_name: fullName,
        title: title || null,
        company_name: companyName || null,
        updated_at: new Date().toISOString(),
      });

      if (updateError) throw updateError;

      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to save";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  const displayName =
    [firstName, lastName].filter(Boolean).join(" ") ||
    profile?.full_name ||
    "Your Profile";

  return (
    <PageShell size="form">
      <BackLink href="/" className="-mb-3">Home</BackLink>
      <PageTitle title="Profile" sub="Your details, password and what the app tells you" icon={User} tone="profile" />


      {/* Edit form */}
      {/* Two columns from 1024px, the same order down a phone. The column break sits after the fifth item. Sections are in A to Z order so people can find them: Community prices, Details for entry cards, Home place, Notifications, Password, Personal information, Recommend, Sharing, Sign-in email, Telegram, Your data. */}
      <AccordionGroup className="lg:columns-2 lg:gap-4 lg:space-y-0 lg:[&>*]:mb-3 lg:[&>*]:break-inside-avoid">
      {/* Avatar + basic info card */}
      <div className="pb-3 lg:pb-0">
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6">
            <div className="relative">
              <div className="h-24 w-24 rounded-full bg-muted flex items-center justify-center overflow-hidden border-2 border-border">
                {avatarUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={avatarUrl}
                    alt={`${displayName}, your profile photo`}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <User className="h-10 w-10 text-muted-foreground" />
                )}
              </div>
              <Button
                type="button"
                size="icon"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
                className="absolute bottom-0 right-0 h-11 w-11 rounded-full shadow-md"
                title="Change photo"
              >
                <Camera className="h-4 w-4" />
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleAvatarChange}
                className="hidden"
              />
            </div>

            <div className="text-center sm:text-left flex-1">
              <h2 className="text-xl font-semibold">{displayName}</h2>
              <BadgeChip />
              {title && (
                <p className="text-muted-foreground">{title}</p>
              )}
              {companyName && (
                <p className="text-sm text-muted-foreground">{companyName}</p>
              )}
              {email && (
                <p className="text-sm text-muted-foreground mt-1">{email}</p>
              )}
              {uploading && (
                <p className="text-sm text-primary mt-2">Uploading photo...</p>
              )}
            </div>
          </div>
          <PlanCard />
        </CardContent>
      </Card>
      </div>

      <CommunityCard />

      <EntryCardLink />

      <HomePlaceCard />

      <DisplayCard />

      <NotificationsCard />

      <AppLockCard />

      <div className="lg:break-after-column"><PasswordCard /></div>

      <AccountCard
        id="personal"
        title="Personal information"
        icon={User}
        summary={[displayName, title].filter(Boolean).join(" · ") || "Your name, title and company"}
        description="Update your profile details"
      >
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor="firstName" className="text-sm font-medium">
                  First Name
                </label>
                <Input
                  id="firstName"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  placeholder="John"
                />
              </div>
              <div className="space-y-2">
                <label htmlFor="lastName" className="text-sm font-medium">
                  Last Name
                </label>
                <Input
                  id="lastName"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  placeholder="Doe"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="title" className="text-sm font-medium">
                Title / Job Title
              </label>
              <Input
                id="title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Sales Manager"
              />
            </div>

            <div className="space-y-2">
              <label htmlFor="company" className="text-sm font-medium">
                Company
              </label>
              <Input
                id="company"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="Acme Inc."
              />
            </div>

            <BusinessLogoField />

            <div className="space-y-2">
              <p className="text-sm font-medium">Email</p>
              <p className="break-all text-base">{email || "…"}</p>
              <p className="text-xs text-muted-foreground">
                This is the email you sign in with. To change it, open Sign-in email below.
              </p>
            </div>

            {error && (
              <Alert>{error}</Alert>
            )}
            {saved && (
              <Alert variant="success">
                Profile saved successfully
              </Alert>
            )}

            <Button type="submit" disabled={loading}>
              {loading ? "Saving..." : "Save Changes"}
            </Button>
          </form>
      </AccountCard>

      <RecommendCard />

      <SharingCard />

      <EmailCard />

      <TelegramCard />

      <YourDataCard />

      </AccordionGroup>
    </PageShell>
  );
}
