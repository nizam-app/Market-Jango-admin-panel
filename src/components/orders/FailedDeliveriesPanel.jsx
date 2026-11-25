import React, { useEffect, useState } from "react";
import Swal from "sweetalert2";
import {
  assignFailedRedelivery,
  disputeFailedDelivery,
  getFailedDeliveries,
  setFailedDeliveryResponsibility,
} from "../../api/refundApi";
import { getZones } from "../../api/adminApi";

const BRAND = "#FF8C00";

const emptyFilters = {
  order_number: "",
  zone: "",
  driver: "",
  vendor: "",
  from: "",
  to: "",
};

export default function FailedDeliveriesPanel({ scope = "orders" }) {
  const transport = scope === "transport";
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [zones, setZones] = useState([]);
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);

  const load = async (next = filters) => {
    try {
      setLoading(true);
      setError("");
      const res = await getFailedDeliveries({
        scope,
        order_number: next.order_number || undefined,
        zone: next.zone || undefined,
        driver: next.driver || undefined,
        vendor: next.vendor || undefined,
        from: next.from || undefined,
        to: next.to || undefined,
      });
      const page = res.data?.data || {};
      const list = Array.isArray(page.data) ? page.data : Array.isArray(page) ? page : [];
      setRows(list);
    } catch (e) {
      setError(e?.response?.data?.message || e.message || "Failed to load cases");
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    getZones(200)
      .then((res) => {
        const list = res.data?.data?.data || res.data?.data || [];
        setZones(Array.isArray(list) ? list : []);
      })
      .catch(() => setZones([]));
  }, []);

  useEffect(() => {
    load(filters);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, filters]);

  const act = async (title, fn) => {
    try {
      await fn();
      await Swal.fire({ icon: "success", title, confirmButtonColor: BRAND });
      load();
    } catch (e) {
      Swal.fire({
        icon: "error",
        title: "Failed",
        text: e?.response?.data?.message || e.message,
        confirmButtonColor: BRAND,
      });
    }
  };

  const chooseResponsibility = async (row) => {
    const { value } = await Swal.fire({
      title: "Who is responsible?",
      input: "select",
      inputOptions: { buyer: "Buyer", driver: "Driver", vendor: "Vendor" },
      showCancelButton: true,
      confirmButtonColor: BRAND,
    });
    if (!value) return;
    act("Responsibility saved", () => setFailedDeliveryResponsibility(row.id, value));
  };

  const assignDriver = async (row) => {
    const { value } = await Swal.fire({
      title: "Redelivery driver id",
      input: "number",
      showCancelButton: true,
      confirmButtonColor: BRAND,
    });
    if (!value) return;
    act("Redelivery assigned", () => assignFailedRedelivery(row.id, value));
  };

  const columns = transport
    ? ["Shipment", "Vendor", "Driver", "Zone", "Date", "Status"]
    : ["Order", "Product", "Vendor", "Driver", "Zone", "Date", "Status", "Fee", "Action"];

  return (
    <section className="bg-white rounded-xl border border-gray-200 shadow-sm">
      <div className="px-4 py-3 border-b border-gray-100">
        <h2 className="text-base font-semibold text-gray-800">
          {transport ? "Failed transport shipments" : "Failed deliveries"}
        </h2>
        <form
          className="mt-3 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setFilters({ ...draft });
          }}
        >
          <input
            className="border rounded-lg px-3 py-2 text-sm"
            placeholder={transport ? "Shipment number" : "Order number"}
            value={draft.order_number}
            onChange={(e) => setDraft((f) => ({ ...f, order_number: e.target.value }))}
          />
          <select
            className="border rounded-lg px-3 py-2 text-sm"
            value={draft.zone}
            onChange={(e) => setDraft((f) => ({ ...f, zone: e.target.value }))}
          >
            <option value="">All zones</option>
            {zones.map((zone) => (
              <option key={zone.id} value={zone.name}>{zone.name}</option>
            ))}
          </select>
          <input
            className="border rounded-lg px-3 py-2 text-sm"
            placeholder="Driver"
            value={draft.driver}
            onChange={(e) => setDraft((f) => ({ ...f, driver: e.target.value }))}
          />
          <input
            className="border rounded-lg px-3 py-2 text-sm"
            placeholder="Vendor"
            value={draft.vendor}
            onChange={(e) => setDraft((f) => ({ ...f, vendor: e.target.value }))}
          />
          <input
            type="date"
            className="border rounded-lg px-3 py-2 text-sm"
            value={draft.from}
            onChange={(e) => setDraft((f) => ({ ...f, from: e.target.value }))}
          />
          <input
            type="date"
            className="border rounded-lg px-3 py-2 text-sm"
            value={draft.to}
            onChange={(e) => setDraft((f) => ({ ...f, to: e.target.value }))}
          />
          <div className="flex gap-2 col-span-2">
            <button type="submit" className="px-3 py-2 rounded-lg text-white text-sm" style={{ background: BRAND }}>
              Search
            </button>
            <button
              type="button"
              className="px-3 py-2 rounded-lg border text-sm"
              onClick={() => {
                setDraft(emptyFilters);
                setFilters(emptyFilters);
              }}
            >
              Reset
            </button>
          </div>
        </form>
      </div>
      {error && <p className="px-4 py-2 text-sm text-red-600">{error}</p>}
      <div className="overflow-x-auto">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              {columns.map((label) => (
                <th key={label} className="px-4 py-2 text-left text-xs font-medium text-gray-600 uppercase">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={columns.length} className="px-4 py-6 text-gray-500">Loading…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={columns.length} className="px-4 py-6 text-gray-500">No rows match these filters.</td></tr>
            ) : rows.map((row) => (
              <tr key={`${scope}-${row.id}`} className="border-t border-gray-100">
                <td className="px-4 py-2">{transport ? row.shipment_number || row.id : row.order_number || "—"}</td>
                {transport ? null : <td className="px-4 py-2">{row.product_name || "—"}</td>}
                <td className="px-4 py-2">{row.vendor_name || "—"}</td>
                <td className="px-4 py-2">{row.driver_name || "—"}</td>
                <td className="px-4 py-2">{row.zone || "—"}</td>
                <td className="px-4 py-2">{row.created_at ? String(row.created_at).slice(0, 10) : "—"}</td>
                <td className="px-4 py-2">{row.status}{row.frozen ? " · frozen" : ""}</td>
                {transport ? null : <td className="px-4 py-2">{row.redelivery_fee ?? "—"}</td>}
                {transport ? null : (
                  <td className="px-4 py-2">
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="text-xs underline" onClick={() => chooseResponsibility(row)}>Responsibility</button>
                      <button type="button" className="text-xs underline" onClick={() => act("Case disputed", () => disputeFailedDelivery(row.id))}>Dispute</button>
                      <button type="button" className="text-xs underline" onClick={() => assignDriver(row)}>Assign</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
