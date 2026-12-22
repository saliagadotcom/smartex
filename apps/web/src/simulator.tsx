import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Turn } from "@smartex/domain";
import "./style.css";

function Conversation() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [live, setLive] = useState(false);
  const [state, setState] = useState<
    "loading" | "ready" | "sending" | "unavailable" | "interrupted"
  >("loading");
  const [draft, setDraft] = useState(() => sessionStorage.getItem("draft") ?? "");
  useEffect(() => {
    fetch("/api/turns")
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        setTurns(data.turns);
        setLive(data.live);
        setState("ready");
      })
      .catch(() => setState("unavailable"));
  }, []);
  async function send() {
    if (state !== "ready" || !draft.trim()) return;
    setState("sending");
    const turn = { question: draft.trim(), answer: "" };
    setTurns([...turns, turn]);
    setDraft("");
    try {
      const response = await fetch("/api/turns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(turn.question),
      });
      if (!response.ok || !response.body) throw new Error();
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let answer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        answer += value;
        setTurns([...turns, { ...turn, answer }]);
      }
      sessionStorage.removeItem("draft");
      setState("ready");
    } catch {
      setDraft(draft);
      setState("interrupted");
    }
  }
  const failed = state === "unavailable" || state === "interrupted";
  return (
    <main>
      <header>
        <strong>
          <span>✳</span> SmartEx
        </strong>
        <small>{live ? "Fireworks" : "Local simulator"}</small>
      </header>
      <section aria-label="Conversation">
        {!turns.length && state === "ready" && (
          <div className="empty">
            <h1>Start a conversation</h1>
            <p>
              {live ? "Replies use Fireworks." : "Try a message with a scripted reply."} Completed
              exchanges stay in local PostgreSQL.
            </p>
          </div>
        )}
        {turns.map((turn, i) => (
          <article key={i}>
            <h2>You</h2>
            <p>{turn.question}</p>
            <h2>SmartEx</h2>
            <p>{turn.answer || "…"}</p>
          </article>
        ))}
      </section>
      <div role="status">
        {state === "loading"
          ? "Loading conversation…"
          : state === "sending"
            ? "Receiving reply…"
            : state === "unavailable"
              ? "History unavailable."
              : state === "interrupted"
                ? "Reply interrupted. Reload to check history. Your draft is saved in this tab."
                : ""}{" "}
        {failed && <button onClick={() => location.reload()}>Reload</button>}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <input
          aria-label="Message"
          placeholder="Write a message…"
          maxLength={2000}
          value={draft}
          onChange={(e) => {
            sessionStorage.setItem("draft", e.target.value);
            setDraft(e.target.value);
          }}
          readOnly={state !== "ready"}
        />
        <button disabled={state !== "ready" || !draft.trim()}>Send ↑</button>
      </form>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<Conversation />);
