"use client";

import { translate, type TKey } from "@together/i18n/translate";
import {
  type AnyBlock,
  BLOCKS,
  type BlockConfig,
  isBlockType,
  LAYOUT_ICONS,
  type LayoutScreenSpec,
  type LayoutSpec,
  labelText,
  type ResolvedTab,
  resolveTabs,
  type ScreenBlock,
  type TripRoleName,
  visibleBlocks,
  visibleMoreMenu,
  featureOn,
} from "@together/shared/layout/index";
import { colors, glass } from "@together/shared/tokens";
import { api } from "@together/backend/api";
import { packTotalKm } from "@together/shared/route/index";
import { useQuery } from "convex/react";
import { ChevronRight } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { TrailLinePreview } from "../trail/TrailLine";
import { RegionsPreview } from "./blockForms";
import { LayoutIcon } from "./icons";

/**
 * A phone-sized approximation of the app for the editor: the same tab resolution (resolveTabs), visibility and
 * feature rules as the app, drawn with the app's design tokens. Existing app screens show as labelled placeholders.
 */

type Locale = "he" | "en" | "ar" | "es";

const GUIDE: Record<Locale, string> = { en: "Guide", he: "המדריך", ar: "المرشد", es: "Guía" };

export function builtinTabLabel(builtin: ScreenBlock, locale: Locale): string {
  if (builtin === "guide") return GUIDE[locale];
  const key = { now: "trip.nav.home", schedule: "trip.nav.schedule", places: "trip.nav.places", map: "trip.nav.map", more: "trip.nav.more" }[builtin];
  return translate(locale, key as TKey);
}

const card: CSSProperties = { background: colors.paper, borderRadius: 22, border: `1px solid ${colors.chart200}`, boxShadow: "0 8px 18px rgba(15,27,45,0.06)" };

export function PhonePreview({
  spec,
  role,
  locale,
  screenId,
  selectedBlockId,
  onOpenScreen,
  onSelectBlock,
  trip,
}: {
  spec: LayoutSpec;
  role: TripRoleName;
  locale: Locale;
  screenId: string | null;
  selectedBlockId: string | null;
  onOpenScreen: (screenId: string) => void;
  onSelectBlock: (screenId: string, blockId: string) => void;
  trip: { name: string; cover: string | null };
}) {
  const tabs = resolveTabs(spec, role);
  const screen = spec.screens.find((candidate) => candidate.id === screenId) ?? tabs[0]?.screen ?? null;
  const activeTab = tabs.find((tab) => tab.screen.id === screen?.id);
  const rtl = locale === "he" || locale === "ar";
  const t = (key: string, vars?: Record<string, string | number>) => translate(locale, key as TKey, vars);
  return (
    <div className="mx-auto w-[340px] shrink-0 rounded-[44px] border-[10px] border-[#121d31] bg-[#121d31] shadow-xl">
      <div dir={rtl ? "rtl" : "ltr"} lang={locale} className="relative flex h-[680px] flex-col overflow-hidden rounded-[34px]" style={{ background: colors.chart50, color: colors.ink900 }}>
        <div className="flex h-7 shrink-0 items-center justify-center text-[10px] font-semibold text-ink-700">9:41</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
          {screen ? (
            <ScreenBody
              screen={screen}
              spec={spec}
              role={role}
              locale={locale}
              t={t}
              trip={trip}
              asTab={Boolean(activeTab)}
              selectedBlockId={selectedBlockId}
              onSelectBlock={(blockId) => onSelectBlock(screen.id, blockId)}
              onOpenScreen={onOpenScreen}
            />
          ) : (
            <p className="pt-10 text-center text-xs text-ink-500">No screen</p>
          )}
        </div>
        <TabBar tabs={tabs} active={activeTab?.tab.id ?? null} locale={locale} accent={spec.theme?.accent ?? colors.ink900} onPress={(tab) => onOpenScreen(tab.screen.id)} />
      </div>
    </div>
  );
}

function TabBar({ tabs, active, locale, accent, onPress }: { tabs: ResolvedTab[]; active: string | null; locale: Locale; accent: string; onPress: (tab: ResolvedTab) => void }) {
  return (
    <nav className="flex shrink-0 border-t px-1 pb-4 pt-1.5" style={{ borderColor: colors.chart200, background: colors.chart50 }}>
      {tabs.map((resolved) => {
        const on = resolved.tab.id === active;
        const label = labelText(resolved.tab.label, locale) || (resolved.builtin ? builtinTabLabel(resolved.builtin, locale) : resolved.tab.id);
        return (
          <button key={resolved.tab.id} type="button" onClick={() => onPress(resolved)} className="flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1" style={{ color: on ? accent : colors.ink400 }} title={`route: ${resolved.route} · sf: ${JSON.stringify(LAYOUT_ICONS[resolved.tab.icon].sf)}`}>
            <LayoutIcon name={resolved.tab.icon} size={20} />
            <span className="w-full truncate text-center text-[10px] font-medium">{label}</span>
          </button>
        );
      })}
    </nav>
  );
}

type T = (key: string, vars?: Record<string, string | number>) => string;

function ScreenBody({
  screen,
  spec,
  role,
  locale,
  t,
  trip,
  asTab,
  selectedBlockId,
  onSelectBlock,
  onOpenScreen,
}: {
  screen: LayoutScreenSpec;
  spec: LayoutSpec;
  role: TripRoleName;
  locale: Locale;
  t: T;
  trip: { name: string; cover: string | null };
  asTab: boolean;
  selectedBlockId: string | null;
  onSelectBlock: (blockId: string) => void;
  onOpenScreen: (screenId: string) => void;
}) {
  const blocks = visibleBlocks(screen, role, spec);
  const title = labelText(screen.title, locale);
  const hidden = screen.blocks.length - blocks.length;
  return (
    <div className="space-y-3 pt-2">
      {asTab && title && !(screen.blocks.length === 1 && BLOCKS[screen.blocks[0].type as keyof typeof BLOCKS]?.kind === "screen") ? (
        <div>
          <div className="text-[11px]" style={{ color: colors.ink500 }}>
            {trip.name}
          </div>
          <div className="font-serif text-[26px] leading-tight">{title}</div>
        </div>
      ) : null}
      {blocks.map((block) => (
        <button
          key={block.id}
          type="button"
          onClick={() => onSelectBlock(block.id)}
          className={`block w-full rounded-[24px] text-start outline-offset-2 ${selectedBlockId === block.id ? "outline outline-2 outline-[#3b6fb6]" : "hover:outline hover:outline-1 hover:outline-[#a8b3c2]"}`}
        >
          <PreviewBlock block={block} spec={spec} role={role} locale={locale} t={t} trip={trip} onOpenScreen={onOpenScreen} />
        </button>
      ))}
      {hidden > 0 && <p className="text-center text-[10px] text-ink-400">{hidden} hidden for this role / feature</p>}
    </div>
  );
}

function Placeholder({ icon, title, note }: { icon: keyof typeof LAYOUT_ICONS; title: string; note: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-4 py-14 text-center" style={{ ...card, background: colors.chart100 }}>
      <LayoutIcon name={icon} size={28} className="text-ink-500" />
      <div className="text-[15px] font-medium">{title}</div>
      <div className="text-[11px]" style={{ color: colors.ink500 }}>
        {note}
      </div>
    </div>
  );
}

function Row({ icon, label, description }: { icon: keyof typeof LAYOUT_ICONS; label: string; description?: string }) {
  return (
    <div className="flex items-center gap-3 border-b px-3.5 py-2.5 last:border-0" style={{ borderColor: colors.chart200 }}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[13px]" style={{ background: colors.chart50 }}>
        <LayoutIcon name={icon} size={16} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{label}</span>
        {description ? (
          <span className="block truncate text-[11px]" style={{ color: colors.ink500 }}>
            {description}
          </span>
        ) : null}
      </span>
      <ChevronRight size={14} className="text-ink-300 rtl:rotate-180" />
    </div>
  );
}

function Title({ children }: { children: ReactNode }) {
  return children ? <div className="mb-1.5 font-serif text-[19px]">{children}</div> : null;
}

function PreviewBlock({ block, spec, role, locale, t, trip, onOpenScreen }: { block: AnyBlock; spec: LayoutSpec; role: TripRoleName; locale: Locale; t: T; trip: { name: string; cover: string | null }; onOpenScreen: (id: string) => void }) {
  const L = (label: Parameters<typeof labelText>[0]) => labelText(label, locale);
  if (!isBlockType(block.type)) return null;
  const c = (block.config ?? {}) as Record<string, unknown>;
  switch (block.type) {
    case "now":
      return (
        <div className="relative -mx-4 -mt-2 flex h-[330px] flex-col justify-end bg-cover bg-center p-4" style={{ backgroundColor: colors.route700, backgroundImage: trip.cover ? `linear-gradient(rgba(7,12,22,.3),rgba(7,12,22,.85)),url(${trip.cover})` : undefined }}>
          <div className="space-y-1 rounded-[22px] p-4" style={{ background: glass.bg, border: `1px solid ${glass.border}` }}>
            <div className="text-[11px]" style={{ color: colors.ink700 }}>
              {t("trip.nav.home")}
            </div>
            <div className="font-serif text-[24px] leading-tight">{trip.name}</div>
            <div className="text-[11px]" style={{ color: colors.ink500 }}>
              The app&apos;s Now screen (cover, next event, today)
            </div>
          </div>
        </div>
      );
    case "guide":
      return <Placeholder icon="sparkles" title={GUIDE[locale]} note="The AI guide chat (existing screen)" />;
    case "schedule":
      return <Placeholder icon="calendar" title={t("trip.nav.schedule")} note="The trip's schedule (existing screen)" />;
    case "places":
      return <Placeholder icon="pin" title={t("trip.nav.places")} note="Saved places, list ⇄ map (existing screen)" />;
    case "map":
      return <Placeholder icon="map" title={t("trip.nav.map")} note="Saved places, opening on the map" />;
    case "more":
      return <MorePreview spec={spec} role={role} locale={locale} t={t} trip={trip} onOpenScreen={onOpenScreen} />;
    case "polls":
    case "expenses":
    case "documents":
    case "members":
    case "families": {
      const copy: Record<string, [string, string?]> = {
        polls: [t("settings.more.polls"), t("settings.more.pollsDescription")],
        expenses: [t("settings.more.expenses"), t("settings.more.expensesDescription")],
        documents: [t("settings.more.documents"), t("settings.more.documentsDescription")],
        members: [t("product.admin.members", { count: 0 })],
        families: [BLOCKS.families.name],
      };
      return (
        <div style={card} className="overflow-hidden">
          <Row icon={BLOCKS[block.type].icon} label={copy[block.type][0]} description={copy[block.type][1]} />
        </div>
      );
    }
    case "hero": {
      const h = c as BlockConfig<"hero">;
      const image = h.image ?? (h.useTripCover ? (spec.theme?.cover ?? trip.cover) : null);
      return (
        <div className="flex flex-col justify-end overflow-hidden rounded-[28px] bg-cover bg-center p-3" style={{ minHeight: h.height ?? 220, backgroundColor: colors.route700, backgroundImage: image ? `linear-gradient(rgba(7,12,22,.05),rgba(7,12,22,.55)),url(${image})` : undefined }}>
          <div className="rounded-[22px] p-3.5" style={{ background: glass.bg, border: `1px solid ${glass.border}` }}>
            <div className="font-serif text-[21px] leading-tight">{L(h.title)}</div>
            {L(h.subtitle) ? <div className="text-[12px]" style={{ color: colors.ink700 }}>{L(h.subtitle)}</div> : null}
          </div>
        </div>
      );
    }
    case "richText": {
      const r = c as BlockConfig<"richText">;
      return (
        <div style={card} className="space-y-1.5 p-4 text-[13px] leading-relaxed">
          <Title>{L(r.title)}</Title>
          {L(r.body)
            .split("\n")
            .map((line, index) =>
              line.startsWith("# ") ? (
                <div key={index} className="text-[15px] font-medium">
                  {line.slice(2)}
                </div>
              ) : /^[-•] /.test(line) ? (
                <div key={index} className="flex gap-1.5 ps-1">
                  <span style={{ color: colors.brass700 }}>•</span>
                  <span dangerouslySetInnerHTML={{ __html: bold(line.slice(2)) }} />
                </div>
              ) : line.trim() ? (
                <div key={index} dangerouslySetInnerHTML={{ __html: bold(line) }} />
              ) : (
                <div key={index} className="h-1" />
              )
            )}
        </div>
      );
    }
    case "image": {
      const i = c as BlockConfig<"image">;
      return (
        <div className="space-y-1">
          {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an arbitrary URL */}
          <img src={i.url} alt="" className="w-full rounded-[28px] object-cover" style={{ aspectRatio: String(i.aspect ?? 1.5), background: colors.chart100 }} />
          {L(i.caption) ? <div className="text-[11px]" style={{ color: colors.ink500 }}>{L(i.caption)}</div> : null}
        </div>
      );
    }
    case "button": {
      const b = c as BlockConfig<"button">;
      const tone = b.tone === "brass" ? { background: colors.brass500, color: colors.night950 } : b.tone === "soft" ? { background: colors.chart100, color: colors.ink700 } : { background: colors.ink900, color: colors.paper };
      return (
        <div className="flex h-12 items-center justify-center gap-2 rounded-2xl text-[14px] font-medium" style={tone}>
          {b.icon ? <LayoutIcon name={b.icon} size={16} /> : null}
          {L(b.label)}
        </div>
      );
    }
    case "buttonRow": {
      const r = c as BlockConfig<"buttonRow">;
      return (
        <div className="flex gap-2">
          {r.buttons.map((button, index) => (
            <div key={index} style={card} className="flex flex-1 flex-col items-center gap-1.5 px-1 py-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-[13px]" style={{ background: colors.chart50 }}>
                <LayoutIcon name={button.icon ?? "star"} size={17} />
              </span>
              <span className="line-clamp-2 text-center text-[11px] font-medium">{L(button.label)}</span>
            </div>
          ))}
        </div>
      );
    }
    case "cardList": {
      const l = c as BlockConfig<"cardList">;
      return (
        <div className="space-y-2">
          <Title>{L(l.title)}</Title>
          {l.items.map((item) => (
            <div key={item.id} style={card} className="flex items-center gap-3 p-2.5">
              {item.image ? (
                // eslint-disable-next-line @next/next/no-img-element -- admin preview of an arbitrary URL
                <img src={item.image} alt="" className="h-12 w-12 rounded-2xl object-cover" />
              ) : (
                <span className="flex h-10 w-10 items-center justify-center rounded-2xl" style={{ background: colors.chart50 }}>
                  <LayoutIcon name={item.icon ?? "star"} />
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-medium">{L(item.title)}</span>
                {L(item.subtitle) ? <span className="block text-[11px]" style={{ color: colors.ink500 }}>{L(item.subtitle)}</span> : null}
              </span>
              {item.action ? <ChevronRight size={14} className="text-ink-300 rtl:rotate-180" /> : null}
            </div>
          ))}
        </div>
      );
    }
    case "countdown": {
      const d = c as BlockConfig<"countdown">;
      return (
        <div style={card} className="p-4">
          <div className="text-[12px] font-medium" style={{ color: colors.brass700 }}>
            {L(d.title)}
          </div>
          <div dir="ltr" className="mt-2 flex gap-4 border-t pt-2 font-serif text-[22px]" style={{ borderColor: colors.chart200 }}>
            {[t("trip.countdown.days"), t("trip.countdown.hours"), t("trip.countdown.minutes")].map((unit, index) => (
              <div key={unit} className="text-center">
                {[12, "04", 30][index]}
                <div className="font-sans text-[10px]" style={{ color: colors.ink500 }}>
                  {unit}
                </div>
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "checklist": {
      const k = c as BlockConfig<"checklist">;
      return (
        <div>
          <Title>{L(k.title) || t(k.scope === "user" ? "layout.checklist.mine" : k.scope === "family" ? "layout.checklist.family" : "layout.checklist.trip")}</Title>
          <div style={card} className="overflow-hidden">
            <div className="space-y-1.5 p-3">
              <div className="text-[11px]" style={{ color: colors.ink500 }}>
                {t("layout.checklist.progress", { done: 0, total: k.items.length })}
              </div>
              <div className="h-1.5 rounded-full" style={{ background: colors.chart100 }} />
            </div>
            {k.items.map((item) => (
              <div key={item.id} className="flex items-center gap-2.5 border-t px-3 py-2.5 text-[13px]" style={{ borderColor: colors.chart200 }}>
                <span className="h-5 w-5 shrink-0 rounded-md border-[1.5px]" style={{ borderColor: colors.chart300 }} />
                {L(item.label)}
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "progressMap": {
      const p = c as BlockConfig<"progressMap">;
      return (
        <div>
          <Title>{L(p.title)}</Title>
          <div style={card} className="overflow-hidden">
            <div className="space-y-1 p-3">
              <div className="font-serif text-[24px]">{t("layout.progress.percent", { percent: 0 })}</div>
              <div className="text-[11px]" style={{ color: colors.ink500 }}>
                {t("layout.progress.sections", { done: 0, total: p.regions.length })}
              </div>
              {L(p.motivation) ? <div className="text-[11px]" style={{ color: colors.brass700 }}>{L(p.motivation)}</div> : null}
            </div>
            <div dir="ltr" className="flex justify-center border-y" style={{ borderColor: colors.chart200, background: colors.chart50 }}>
              <RegionsPreview regions={p.regions} width={290} height={220} />
            </div>
            {p.regions.slice(0, 6).map((region, index) => (
              <div key={region.id} className="flex items-center gap-2.5 px-3 py-2 text-[13px]">
                <span className="flex h-5 w-5 items-center justify-center rounded-full border-[1.5px] text-[10px]" style={{ borderColor: colors.chart300, color: colors.ink500 }}>
                  {index + 1}
                </span>
                {L(region.label)}
              </div>
            ))}
            {p.regions.length > 6 ? <div className="px-3 pb-2 text-[11px] text-ink-400">+{p.regions.length - 6}</div> : null}
          </div>
        </div>
      );
    }
    case "quiz": {
      const q = c as BlockConfig<"quiz">;
      const first = q.questions[0];
      return (
        <div>
          <Title>{L(q.title)}</Title>
          <div style={card} className="space-y-2.5 p-4">
            <div className="flex justify-between text-[11px]">
              <span style={{ color: colors.ink500 }}>{t("layout.quiz.question", { index: 1, total: q.questions.length })}</span>
              <span className="font-semibold" style={{ color: colors.brass700 }}>
                {t("layout.quiz.score", { points: 0 })}
              </span>
            </div>
            {first ? (
              <>
                <div className="text-[15px] font-medium">{L(first.prompt)}</div>
                {first.options.map((option, index) => (
                  <div key={index} className="rounded-[14px] border-[1.5px] px-3 py-2.5 text-[13px] font-medium" style={{ borderColor: index === first.correct ? colors.route300 : colors.chart200 }}>
                    {L(option)}
                  </div>
                ))}
              </>
            ) : null}
          </div>
        </div>
      );
    }
    case "bingo": {
      const g = c as BlockConfig<"bingo">;
      return (
        <div>
          <Title>{L(g.title) || t("layout.bingo.title")}</Title>
          <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${g.size}, minmax(0, 1fr))` }}>
            {g.cells.map((cell) => (
              <div key={cell.id} style={{ ...card, borderRadius: 14 }} className="flex aspect-square items-center justify-center p-1 text-center text-[10px] font-medium">
                {L(cell.label)}
              </div>
            ))}
          </div>
        </div>
      );
    }
    case "leaderboard": {
      const b = c as BlockConfig<"leaderboard">;
      return (
        <div>
          <Title>{L(b.title)}</Title>
          <div style={card} className="overflow-hidden">
            {(b.groupBy === "family" ? ["Levi", "Cohen", "Tal"] : ["Noa", "Omer", "Dana"]).map((name, index) => (
              <div key={name} className="flex items-center gap-3 border-b px-3 py-2.5 text-[13px] last:border-0" style={{ borderColor: colors.chart200 }}>
                <span className="flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-semibold text-white" style={{ background: [colors.brass500, colors.ink300, colors.terra500][index] }}>
                  {index + 1}
                </span>
                <span className="flex-1 font-medium">{name}</span>
                <span className="font-semibold tabular-nums">{t("layout.leaderboard.points", { points: [70, 40, 20][index] })}</span>
              </div>
            ))}
          </div>
        </div>
      );
    }
    // Route expedition (renderer 2): the default route with no progress; the real data lives in the trip's Trail tab
    case "trailMap":
      return <RouteMapPreview t={t} />;
    case "trailProgress": {
      const p = c as BlockConfig<"trailProgress">;
      return (
        <div className="space-y-2">
          <Title>{L(p.title)}</Title>
          <div style={card} className="space-y-1 p-3">
            <div className="font-serif text-[24px]">0%</div>
            <div className="h-2 rounded-full" style={{ background: colors.chart100 }} />
            <div className="text-[11px]" style={{ color: colors.ink500 }}>
              {t("trail.progress.empty")}
            </div>
          </div>
          {p.regions ? <Placeholder icon="map" title={t("trail.progress.regions")} note="One bar per region of the route" /> : null}
          {p.leaderboard ? <Placeholder icon="trophy" title={t("trail.progress.leaderboard")} note="Families by km and segments" /> : null}
          {p.badges ? <Placeholder icon="star" title={t("trail.progress.badges")} note="Milestones and regions" /> : null}
          {p.more ? (
            <button type="button" onClick={() => onOpenScreen(p.more!.screen)} className="w-full rounded-[22px] px-3 py-3 text-start text-[13px] font-medium" style={{ background: colors.route100, color: colors.route700 }}>
              {L(p.more.label)} →
            </button>
          ) : null}
        </div>
      );
    }
    case "trailOutings":
      return <Placeholder icon="hiking" title={L((c as BlockConfig<"trailOutings">).title) || t("trail.outings.title")} note={t("trail.outings.plan")} />;
    case "trailNext":
      return <Placeholder icon="flag" title={L((c as BlockConfig<"trailNext">).title) || t("trail.outing.newTitle")} note={t("trail.next.none")} />;
    case "trailPhotos":
      return <Placeholder icon="camera" title={L((c as BlockConfig<"trailPhotos">).title) || t("trail.photos.title")} note={t("trail.photos.empty")} />;
    case "gallery": {
      const g = c as BlockConfig<"gallery">;
      return (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-serif text-[19px]">{L(g.title) || t("gallery.title")}</span>
            {(g.uploaders !== "organizers" || role === "owner" || role === "admin") && (
              <span className="text-[12px] font-medium" style={{ color: colors.route700 }}>
                {t("gallery.add")}
              </span>
            )}
          </div>
          <div className="flex gap-1.5 text-[11px]">
            <span className="rounded-full px-2.5 py-1 text-white" style={{ background: colors.ink900 }}>
              {t("gallery.byDay")}
            </span>
            <span className="rounded-full px-2.5 py-1" style={{ background: colors.chart100 }}>
              {t("gallery.byPlace")}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="aspect-square rounded-[10px]" style={{ background: colors.chart100 }} />
            ))}
          </div>
        </div>
      );
    }
    case "embed": {
      const e = c as BlockConfig<"embed">;
      return (
        <div style={card} className="overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element -- admin preview of an arbitrary URL */}
          {e.image ? <img src={e.image} alt="" className="aspect-[2/1] w-full object-cover" /> : null}
          <div className="space-y-1 p-3.5">
            <div className="text-[15px] font-medium">{L(e.title)}</div>
            {L(e.description) ? <div className="text-[11px]" style={{ color: colors.ink500 }}>{L(e.description)}</div> : null}
            <div className="text-[12px] font-medium" style={{ color: colors.brass700 }}>
              {t("layout.open")} · {safeHost(e.url)}
            </div>
          </div>
        </div>
      );
    }
  }
}

function MorePreview({ spec, role, locale, t, trip, onOpenScreen }: { spec: LayoutSpec; role: TripRoleName; locale: Locale; t: T; trip: { name: string }; onOpenScreen: (id: string) => void }) {
  const sections = visibleMoreMenu(spec, role);
  const organizer = role === "owner" || role === "admin";
  const on = (feature: Parameters<typeof featureOn>[1]) => featureOn(spec, feature);
  const defaults: [keyof typeof LAYOUT_ICONS, string, string?][] = [
    ...(on("polls") ? [["vote", t("settings.more.polls"), t("settings.more.pollsDescription")] as [keyof typeof LAYOUT_ICONS, string, string]] : []),
    ...(on("expenses") ? [["wallet", t("settings.more.expenses"), t("settings.more.expensesDescription")] as [keyof typeof LAYOUT_ICONS, string, string]] : []),
    ...(on("families") ? [["users", BLOCKS.families.name] as [keyof typeof LAYOUT_ICONS, string]] : []),
    ...(on("documents") ? [["ticket", t("settings.more.documents"), t("settings.more.documentsDescription")] as [keyof typeof LAYOUT_ICONS, string, string]] : []),
    ...(organizer ? [["userPlus", t("product.admin.inviteTitle")] as [keyof typeof LAYOUT_ICONS, string], ["users", t("product.admin.members", { count: 0 })] as [keyof typeof LAYOUT_ICONS, string]] : []),
  ];
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[11px]" style={{ color: colors.ink500 }}>
          {trip.name}
        </div>
        <div className="font-serif text-[26px]">{t("settings.more.title")}</div>
      </div>
      {on("guide") && (
        <div className="flex items-center gap-3 rounded-[22px] border p-3" style={{ background: colors.paper, borderColor: colors.brass300 }}>
          <span className="flex h-10 w-10 items-center justify-center rounded-full" style={{ background: colors.brass100 }}>
            <LayoutIcon name="sparkles" />
          </span>
          <span className="flex-1 text-[14px] font-medium">{GUIDE[locale]}</span>
          <ChevronRight size={15} style={{ color: colors.brass700 }} className="rtl:rotate-180" />
        </div>
      )}
      {sections
        ? sections.map((section) => (
            <div key={section.id} className="space-y-1.5">
              {labelText(section.title, locale) ? <div className="font-serif text-[19px]">{labelText(section.title, locale)}</div> : null}
              <div style={card} className="overflow-hidden">
                {section.rows.map((row) => (
                  <div key={row.id} onClick={(event) => {
                      if (row.action.kind !== "screen") return;
                      event.stopPropagation();
                      onOpenScreen(row.action.screen);
                    }}>
                    <Row icon={row.icon} label={labelText(row.label, locale)} description={labelText(row.description, locale) || undefined} />
                  </div>
                ))}
              </div>
            </div>
          ))
        : defaults.length > 0 && (
            <div className="space-y-1.5">
              <div className="font-serif text-[19px]">{t("settings.more.groupTrip")}</div>
              <div style={card} className="overflow-hidden">
                {defaults.map(([icon, label, description]) => (
                  <Row key={label} icon={icon} label={label} description={description} />
                ))}
              </div>
            </div>
          )}
      <div className="space-y-1.5">
        <div className="font-serif text-[19px]">{t("settings.more.groupApp")}</div>
        <div style={card} className="overflow-hidden">
          <Row icon="settings" label={t("settings.title")} />
          <Row icon="grid" label={t("settings.more.myTrips")} />
          <Row icon="user" label={t("product.account.title")} />
        </div>
      </div>
    </div>
  );
}

const escapeHtml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const bold = (text: string) => escapeHtml(text).replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
function safeHost(url: string) {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/** The full-screen route map block with the default route (from the server) and no progress. */
function RouteMapPreview({ t }: { t: T }) {
  const pack = useQuery(api.adminTrail.pack, {});
  return (
    <div className="relative -mx-4 -mt-2 overflow-hidden" style={{ background: colors.chart50, minHeight: 520 }}>
      <div dir="ltr" className="flex justify-center">
        {pack ? <TrailLinePreview pack={pack} width={300} height={520} /> : null}
      </div>
      <div className="absolute inset-x-3 top-2 space-y-1 rounded-[22px] p-3" style={{ background: glass.bg, border: `1px solid ${glass.border}` }}>
        <div className="flex justify-between text-[14px] font-semibold">
          <span>{t("trail.kmOf", { done: "0", total: pack ? String(packTotalKm(pack)) : "…" })}</span>
          <span style={{ color: colors.route700 }}>0%</span>
        </div>
        <div className="text-[11px]" style={{ color: colors.ink500 }}>
          {t("trail.progress.segments", { done: 0, total: pack?.segments.length ?? 0 })}
        </div>
      </div>
      <div className="absolute bottom-1 left-2 text-[9px]" style={{ color: colors.ink500 }}>
        {pack?.attribution}
      </div>
    </div>
  );
}
