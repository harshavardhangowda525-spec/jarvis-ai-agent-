import { useState, useMemo } from "react";
import { money, display } from "../lib/model";
import { motion } from "framer-motion";
const tabs = ["Client balances", "Renewals", "Transactions"];
export function Ledger({ clients, payments, find, open }: any) {
  const [tab, T] = useState(0),
    [query, Q] = useState(""),
    [limit, L] = useState(20);
  const records = useMemo(
    () =>
      tab === 2
        ? payments
        : tab === 1
          ? clients
              .filter((r: any) => r.info.renewal)
              .sort((a: any, b: any) =>
                a.info.renewal.localeCompare(b.info.renewal),
              )
          : clients,
    [clients, payments, tab],
  );
  const q = query.trim().toLowerCase();
  const rows = q
    ? records.filter((r: any) =>
        [(tab === 2 ? find(r.lead) : r)?.name, r.info.note, r.info.service]
          .join(" ")
          .toLowerCase()
          .includes(q),
      )
    : records;
  return (
    <section className="ledger">
      <div className="ptabs">
        {tabs.map((name, i) => (
          <button
            key={name}
            aria-pressed={tab === i}
            onClick={() => {
              T(i);
              L(20);
              Q("");
            }}
          >
            {name}
            {tab === i && <motion.i layoutId="ledger-tab" />}
          </button>
        ))}
      </div>
      <div className="phead">
        <input
          type="search"
          aria-label="Search financial records"
          placeholder="Search financial records"
          value={query}
          onChange={(e) => {
            Q(e.target.value);
            L(20);
          }}
        />
        <small>{rows.length} records</small>
      </div>
      {rows.slice(0, limit).map((r: any) => (
        <button
          className="line"
          key={r.id}
          onClick={() => open(tab === 2 ? r.lead : r.id)}
        >
          {tab === 2 ? (
            <>
              <span>
                {find(r.lead)?.name}
                <small>
                  {display(r.created_at)} · {r.info.note}
                </small>
              </span>
              <b>{money(r.amount)}</b>
            </>
          ) : (
            <>
              <span>
                {r.name}
                <small>
                  {r.info.service}
                  {tab === 0 && r.info.deadline && " · Due " + r.info.deadline}
                </small>
              </span>
              {tab === 1 ? (
                <b>{r.info.renewal}</b>
              ) : (
                <>
                  <span>
                    {money(r.paid)} paid
                    {r.info.cost != null && r.info.cost !== "" && (
                      <small>
                        Contract profit {money(r.agreed - r.info.cost)}
                      </small>
                    )}
                  </span>
                  <b>{money(r.balance)} due</b>
                </>
              )}
            </>
          )}
        </button>
      ))}
      {!rows.length && <p>No matching records</p>}
      {rows.length > limit && (
        <button onClick={() => L(limit + 20)}>
          Show more · {rows.length - limit} remaining
        </button>
      )}
    </section>
  );
}
