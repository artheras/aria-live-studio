import { useEffect, useState } from "react";
import type { RoundSummary } from "@aria-live/shared";
import { ApiRequestError, createApi, errorMessage } from "../lib/api";
import { dateTime } from "../lib/time";
import { Spinner } from "../dashboard/actions";
import { Logo } from "../dashboard/Header";
import { SizeBadge, SourceBadge } from "../dashboard/TaskCard";
import { playCue } from "../lib/sound";
import { copyText } from "../dashboard/Drawer";

const api = createApi(() => null);

const EXEC_TONE: Record<string, string> = {
  succeeded: "good",
  failed: "bad",
  cancelled: "warn",
  running: "info",
  queued: "info",
};

/** "Aria round 3: build succeeded" → "build succeeded" */
function markerChip(label: string): string {
  return label.replace(/^Aria round \d+:?\s*/, "") || label;
}

/** 3723 → "1:02:03" */
function clock(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${mm}:${String(s).padStart(2, "0")}`;
}

export function HistoryCard({ r }: { r: RoundSummary }) {
  return (
    <article className="hcard">
      <header className="hcard__head">
        <span className="hcard__index">Round {r.index}</span>
        <time className="muted">{dateTime(r.openedAt)}</time>
      </header>
      <p className="hcard__prompt">{r.prompt ? `“${r.prompt}”` : <span className="muted">No theme</span>}</p>
      {r.modifiers?.length ? (
        <div className="task__badges">
          {r.modifiers.map((m) => (
            <span key={m} className="badge badge--mod">
              // {m}
            </span>
          ))}
        </div>
      ) : null}
      <dl className="hcard__facts">
        <div>
          <dt>Ideas</dt>
          <dd className="num">{r.ideaCount}</dd>
        </div>
        <div>
          <dt>Voters</dt>
          <dd className="num">{r.voters}</dd>
        </div>
      </dl>
      {r.winner ? (
        <div className="hcard__winner">
          <span className="ballot__num">{r.winner.number}</span>
          <div>
            <p>{r.winner.text}</p>
            <p className="muted">
              @{r.winner.author.displayName || r.winner.author.login} · {r.winner.votes} {r.winner.votes === 1 ? "vote" : "votes"}
            </p>
          </div>
        </div>
      ) : (
        <p className="muted">No winner</p>
      )}
      {r.task && (
        <div className="hcard__task">
          <p className="hcard__task-title">{r.task.title}</p>
          <div className="task__badges">
            <SizeBadge size={r.task.size} />
            <SourceBadge task={{ source: r.task.source, model: null }} />
            <span className={`badge badge--status-${r.task.status}`}>{r.task.status[0]!.toUpperCase() + r.task.status.slice(1)}</span>
          </div>
        </div>
      )}
      {r.execution && (
        <div className="hcard__exec">
          <span className={`pill pill--${EXEC_TONE[r.execution.status] ?? "info"}`}>{r.execution.status}</span>
          {r.execution.branch && <code>{r.execution.branch}</code>}
          <span className="muted">{r.execution.changedFiles.length} files</span>
          {r.execution.clipUrl && (
            <a className="chip chip--clip" href={r.execution.clipUrl} target="_blank" rel="noreferrer">
              Clip
            </a>
          )}
          {r.execution.summary && <p className="hcard__summary">{r.execution.summary}</p>}
        </div>
      )}
      {r.markers && r.markers.length > 0 && (
        <div className="hcard__markers" aria-label="Stream markers">
          {r.markers.map((m, i) =>
            m.url ? (
              <a key={i} className="chip" href={m.url} target="_blank" rel="noreferrer" title={m.label}>
                {markerChip(m.label)} · {clock(m.positionSeconds)}
              </a>
            ) : (
              <span key={i} className="chip chip--muted" title={`${m.label} (no VOD found)`}>
                {markerChip(m.label)} · {clock(m.positionSeconds)}
              </span>
            ),
          )}
          {r.vodUrl && (
            <a className="hcard__vod muted" href={r.vodUrl} target="_blank" rel="noreferrer">
              VOD
            </a>
          )}
        </div>
      )}
    </article>
  );
}

function formatHistoryRecap(rounds: RoundSummary[]): string {
  const coBuilders = new Set<string>();
  const lines = ["# Aria Live Studio — Stream Recap", ""];
  for (const r of rounds) {
    lines.push(`## Round ${r.index}${r.prompt ? `: ${r.prompt}` : ""}`);
    if (r.winner) {
      const author = r.winner.author.displayName || r.winner.author.login;
      coBuilders.add(`@${author}`);
      lines.push(`- **Winner**: ${r.winner.text} (by @${author}, ${r.winner.votes} votes)`);
    }
    if (r.execution?.summary) lines.push(`- **Build**: ${r.execution.summary}`);
    if (r.execution?.changedFiles.length) {
      lines.push(`- **Changed files**: ${r.execution.changedFiles.map((f) => `\`${f}\``).join(", ")}`);
    }
    lines.push("");
  }
  if (coBuilders.size > 0) {
    lines.push("## Co-Builders Credits", Array.from(coBuilders).join(" · "), "");
  }
  return lines.join("\n");
}

function HistoryAnalytics({ rounds }: { rounds: RoundSummary[] }) {
  const totalIdeas = rounds.reduce((s, r) => s + r.ideaCount, 0);
  const totalVoters = rounds.reduce((s, r) => s + r.voters, 0);
  const executed = rounds.filter((r) => Boolean(r.execution));
  const succeeded = executed.filter((r) => r.execution?.status === "succeeded");
  const successRate = executed.length > 0 ? `${Math.round((succeeded.length / executed.length) * 100)}%` : "—";
  const durations = rounds
    .filter((r) => typeof r.closedAt === "number" && r.closedAt >= r.openedAt)
    .map((r) => Math.round((r.closedAt! - r.openedAt) / 1000));
  const avgSec = durations.length > 0 ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : null;
  const avgText =
    avgSec === null ? "—" : avgSec >= 60 ? `${Math.floor(avgSec / 60)}m ${avgSec % 60}s` : `${avgSec}s`;

  return (
    <section className="analytics-strip" aria-label="Session analytics">
      <div className="analytics-stat">
        <span className="analytics-stat__label">Rounds</span>
        <strong className="analytics-stat__val num">{rounds.length}</strong>
      </div>
      <div className="analytics-stat">
        <span className="analytics-stat__label">Total Ideas</span>
        <strong className="analytics-stat__val num">{totalIdeas}</strong>
      </div>
      <div className="analytics-stat">
        <span className="analytics-stat__label">Total Voters</span>
        <strong className="analytics-stat__val num">{totalVoters}</strong>
      </div>
      <div className="analytics-stat">
        <span className="analytics-stat__label">Build Success</span>
        <strong className="analytics-stat__val num">{successRate}</strong>
      </div>
      <div className="analytics-stat">
        <span className="analytics-stat__label">Avg Round</span>
        <strong className="analytics-stat__val num">{avgText}</strong>
      </div>
    </section>
  );
}

export function HistoryPage() {
  const [rounds, setRounds] = useState<RoundSummary[] | null>(null);
  const [error, setError] = useState<{ message: string; auth: boolean } | null>(null);
  const [exportFeedback, setExportFeedback] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "succeeded" | "failed" | "rejected">("all");

  useEffect(() => {
    api.history().then(
      (r) => setRounds([...r].sort((a, b) => b.openedAt - a.openedAt)),
      (e) =>
        setError({
          message: errorMessage(e),
          auth: e instanceof ApiRequestError && (e.status === 401 || e.status === 403),
        }),
    );
  }, []);

  const filtered = (rounds ?? []).filter((r) => {
    if (statusFilter === "succeeded" && r.execution?.status !== "succeeded") return false;
    if (statusFilter === "failed" && r.execution?.status !== "failed" && r.execution?.status !== "cancelled") return false;
    if (statusFilter === "rejected" && r.task?.status !== "rejected") return false;
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      (r.prompt ?? "").toLowerCase().includes(q) ||
      (r.winner?.text ?? "").toLowerCase().includes(q) ||
      (r.task?.title ?? "").toLowerCase().includes(q) ||
      (r.execution?.branch ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="studio studio--history">
      <header className="topbar">
        <Logo />
        <h1 className="topbar__page">History</h1>
        <nav className="topbar__actions">
          {rounds && filtered.length > 0 && (
            <>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={async () => {
                  playCue("click");
                  const ok = await copyText(formatHistoryRecap(filtered));
                  setExportFeedback(ok ? "Recap copied." : "Couldn't copy the recap. Use Download to save it as a Markdown file.");
                }}
              >
                Copy recap
              </button>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  playCue("click");
                  const blob = new Blob([formatHistoryRecap(filtered)], { type: "text/markdown;charset=utf-8" });
                  const url = URL.createObjectURL(blob);
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = "aria-live-stream-recap.md";
                  document.body.appendChild(link);
                  try {
                    link.click();
                  } finally {
                    link.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                  }
                  setExportFeedback(`Download started for ${filtered.length} ${filtered.length === 1 ? "round" : "rounds"}.`);
                }}
              >
                {filtered.length < rounds.length ? `Download filtered (${filtered.length})` : "Download recap (.md)"}
              </button>
            </>
          )}
          <a className="btn btn--secondary btn--sm" href="/">
            Back to studio
          </a>
        </nav>
      </header>
      <main className="history">
        <p role="status" className="muted">{exportFeedback}</p>
        {error ? (
          <div className="screen-center">
            <p className="callout callout--bad">{error.auth ? "Sign in to see past rounds." : error.message}</p>
            {error.auth && (
              <a className="btn btn--primary" href="/auth/twitch/login">
                Connect Twitch
              </a>
            )}
          </div>
        ) : !rounds ? (
          <div className="screen-center">
            <Spinner />
          </div>
        ) : rounds.length === 0 ? (
          <p className="empty empty--big">No finished rounds yet. Run one and it lands here.</p>
        ) : (
          <>
            <HistoryAnalytics rounds={rounds} />
            <div className="history-filters" role="region" aria-label="Filter rounds">
              <input
                type="search"
                className="history-search"
                placeholder="Search theme, winner, or branch..."
                value={query}
                onChange={(e) => { setQuery(e.target.value); setExportFeedback(""); }}
              />
              <div className="history-filter-pills">
                {(
                  [
                    ["all", "All"],
                    ["succeeded", "Succeeded"],
                    ["failed", "Failed"],
                    ["rejected", "Rejected"],
                  ] as const
                ).map(([v, label]) => (
                  <button
                    key={v}
                    type="button"
                    className={`filter-pill ${statusFilter === v ? "is-on" : ""}`}
                    onClick={() => {
                      playCue("click");
                      setStatusFilter(v);
                      setExportFeedback("");
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="muted num history-count">
                {filtered.length}/{rounds.length}
              </span>
            </div>
            {filtered.length === 0 ? (
              <p className="empty">No rounds match your current filter.</p>
            ) : (
              <div className="history__grid">
                {filtered.map((r) => (
                  <HistoryCard key={r.id} r={r} />
                ))}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
