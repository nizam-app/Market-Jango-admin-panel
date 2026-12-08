// src/pages/DriverManagement.jsx
import React, { useState, useEffect, useRef, useMemo } from "react";
import { Link } from "react-router";
import {
  Plus,
  MoreVertical,
  Info,
  CarFront,
  Trash2,
  Edit3,
  CheckCircle2,
  XCircle,
  Clock,
  Search,
  X,
} from "lucide-react";
import Swal from "sweetalert2";
import "sweetalert2/dist/sweetalert2.min.css";

import DriverModal from "../components/drivers/DriverModal";
import { getRoutes } from "../api/routeApi";
import {
  getDriversByStatus,
  createDriver,
  updateDriverStatus,
  getRequestDrivers,
  getApprovedDrivers,
  getSuspendedDrivers,
} from "../api/driverApiUpdate";
import { updateDriverVehicleCapacity } from "../api/driverApi";
import { updateUserInfo } from "../api/userApi";
import axiosClient from "../api/axiosClient";
import { getAllPlans, manualAssignSubscription, getAdminUserChatHistory, getAdminUserBlockList } from "../api/adminApi";
import AdminChatHistoryPanel from "../components/admin/AdminChatHistoryPanel";
import AdminFollowPanel from "../components/admin/AdminFollowPanel";
import AdminLocationFilterBar from "../components/filters/AdminLocationFilterBar";
import { promptAdminStatusChange } from "../utils/adminStatusChangeDialog";

const BRAND = "#FF8C00";
const STATUS_TABS = ["All", "Approved", "Pending", "Rejected"];

const isPdfDocument = (path = "") => {
  const lower = String(path).toLowerCase().split("?")[0];
  return lower.endsWith(".pdf");
};

/** Images from admin-driver (driver.images) or request/approved APIs (images on driver row). */
const collectDriverImages = (...sources) => {
  const merged = [];
  const seen = new Set();
  for (const source of sources) {
    if (!source) continue;
    const list = source?.driver?.images ?? source?.images ?? [];
    if (!Array.isArray(list)) continue;
    for (const img of list) {
      if (!img?.image_path) continue;
      const key = img.id ?? img.image_path;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(img);
    }
  }
  return merged;
};

const driverListFromResponse = (resp) => {
  const payload = resp?.data?.data ?? resp?.data;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload)) return payload;
  return [];
};

const formatTransportTypeLabel = (raw) => {
  if (raw == null || String(raw).trim() === "") return "—";
  const key = String(raw).trim().toLowerCase();
  const labels = {
    car: "Car",
    motorcycle: "Motorcycle",
    air: "Air",
    water: "Water",
  };
  return labels[key] || String(raw).charAt(0).toUpperCase() + String(raw).slice(1);
};

// ---- API item -> table row map ----
const mapApiDriverToRow = (item) => {
  const d = item.driver || {};

  return {
    id: item.id, // user id (React er key)
    driverId: d.id ?? null, // status-update API er jonno

    name: item.name || "Unnamed driver",
    email: item.email || "",
    vehicleType: d.car_name || "N/A",
    vehicleNumber: d.number_plate || d.car_model || "N/A",
    zone: d.zone || "",
    state: d.state || "",
    town: d.town || "",
    transportType: d.transport_type ?? null,
    transportTypeLabel: formatTransportTypeLabel(d.transport_type),
    licenseNumber: d.license_number || "—",
    numberOfRoutes: (d.routes && d.routes.length) ?? item.route_count ?? 0,
    status: item.status || "Pending", // "Approved" | "Pending" | "Rejected"
    rejectionReason: item.note || "",
    joinedDate: item.created_at || null,

    // Extra info for detail modal
    phone: item.phone || "",
    language: item.language || "-",
    isOnline: !!item.is_online,
    lastSeen: item.last_seen || null,
    subscriptionPlanName: item.subscription_plan_name || null,
    subscriptionExpiresAt: item.subscription_expires_at || null,
    maxWeightKg: d.max_weight_kg ?? "",
    maxVolumeM3: d.max_volume_m3 ?? "",

    followers_count: item.followers_count ?? 0,
    followers: item.followers ?? [],

    raw: item,
  };
};

const mapPagedDriversResponse = (res) => {
  const payload = res?.data?.data || {};
  const rows = (payload.data || []).map(mapApiDriverToRow);

  return {
    rows,
    meta: {
      current_page: payload.current_page || 1,
      last_page: payload.last_page || 1,
      total: payload.total ?? rows.length,
      per_page: payload.per_page ?? rows.length,
    },
  };
};

const DriverManagement = () => {
  const [drivers, setDrivers] = useState([]);
  const [pageMeta, setPageMeta] = useState({
    current_page: 1,
    last_page: 1,
    total: 0,
    per_page: 10,
  });

  const [tabTotals, setTabTotals] = useState({
    All: 0,
    Approved: 0,
    Pending: 0,
    Rejected: 0,
  });

  const [activeFilter, setActiveFilter] = useState("All");
  const [loadingDrivers, setLoadingDrivers] = useState(false);
  const [loadingCounts, setLoadingCounts] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  // Detail modal state
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [detailDriver, setDetailDriver] = useState(null);
  const [detailChatMessages, setDetailChatMessages] = useState([]);
  const [detailChatLoading, setDetailChatLoading] = useState(false);
  const [detailChatError, setDetailChatError] = useState(null);
  const [detailBlockData, setDetailBlockData] = useState(null);
  const [detailDriverImages, setDetailDriverImages] = useState([]);
  const [maxWeightKg, setMaxWeightKg] = useState("");
  const [maxVolumeM3, setMaxVolumeM3] = useState("");
  const [savingCapacity, setSavingCapacity] = useState(false);

  const [routes, setRoutes] = useState([]);
  const [isDriverModalOpen, setIsDriverModalOpen] = useState(false);
  const [editingDriver, setEditingDriver] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearching, setIsSearching] = useState(false);
  const debounceTimerRef = useRef(null);
  const [locationFilter, setLocationFilter] = useState({ zone: "", state: "", town: "" });

  const [driverPlans, setDriverPlans] = useState([]);
  const [driverPlansLoaded, setDriverPlansLoaded] = useState(false);

  // ------------ ROUTES -------------
  useEffect(() => {
    async function loadRoutes() {
      try {
        const res = await getRoutes();
        // Handle new paginated response structure: data.data.data
        const routesData = res.data?.data?.data || res.data?.data || [];
        setRoutes(routesData);
      } catch (err) {
        console.error("Failed to load routes for driver modal", err);
      }
    }
    loadRoutes();
  }, []);

  // ------------ TAB TOTAL COUNTS -------------
  const loadTabCounts = async () => {
    try {
      setLoadingCounts(true);
      const [allRes, approvedRes, pendingRes, rejectedRes] =
        await Promise.all([
          getDriversByStatus("All", 1),
          getDriversByStatus("Approved", 1),
          getDriversByStatus("Pending", 1),
          getDriversByStatus("Rejected", 1),
        ]);

      const safeTotal = (res) => res?.data?.data?.total ?? 0;

      setTabTotals({
        All: safeTotal(allRes),
        Approved: safeTotal(approvedRes),
        Pending: safeTotal(pendingRes),
        Rejected: safeTotal(rejectedRes),
      });
    } catch (err) {
      console.error("Failed to load driver counts", err);
    } finally {
      setLoadingCounts(false);
    }
  };

  // ------------ LIST LOAD -------------
  const loadDriversForStatus = async (status, page = 1, search = "") => {
    try {
      setLoadingDrivers(true);
      const res = await getDriversByStatus(status, page, locationFilter, search);
      const { rows, meta } = mapPagedDriversResponse(res);
      
      // Apply client-side filtering if search query exists
      let filteredDrivers = rows;
      if (search.trim()) {
        const searchLower = search.toLowerCase();
        filteredDrivers = rows.filter((driver) => {
          const name = (driver.name || "").toLowerCase();
          const email = (driver.email || "").toLowerCase();
          const phone = (driver.phone || "").toLowerCase();
          const vehicleType = (driver.vehicleType || "").toLowerCase();
          const vehicleNumber = (driver.vehicleNumber || "").toLowerCase();
          const transport = (driver.transportType || "").toLowerCase();
          const transportLabel = (driver.transportTypeLabel || "").toLowerCase();

          return (
            name.includes(searchLower) ||
            email.includes(searchLower) ||
            phone.includes(searchLower) ||
            vehicleType.includes(searchLower) ||
            vehicleNumber.includes(searchLower) ||
            transport.includes(searchLower) ||
            transportLabel.includes(searchLower)
          );
        });
      }
      
      setDrivers(filteredDrivers);
      setPageMeta({
        ...meta,
        total: search.trim() ? filteredDrivers.length : meta.total,
      });
    } catch (err) {
      console.error("Failed to fetch drivers", err);
      Swal.fire({
        icon: "error",
        title: "Failed to load drivers",
        text: "Please check the API or token.",
        confirmButtonColor: BRAND,
      });
    } finally {
      setLoadingDrivers(false);
    }
  };

  // initial load
  useEffect(() => {
    loadTabCounts();
    loadDriversForStatus("All", 1);
  }, []);

  // tab change -> reset to page 1
  useEffect(() => {
    loadDriversForStatus(activeFilter, 1, searchQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeFilter]);

  // Auto-search with debounce when user types
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    if (searchQuery.trim()) {
      setIsSearching(true);
    } else {
      setIsSearching(false);
    }

    debounceTimerRef.current = setTimeout(() => {
      loadDriversForStatus(activeFilter, 1, searchQuery);
    }, 500);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  useEffect(() => {
    loadDriversForStatus(activeFilter, 1, searchQuery);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationFilter]);

  // outside click -> close menu
  useEffect(() => {
    if (openMenuId === null) return;

    const handleClickOutside = (event) => {
      const target = event.target;
      const isMenu = target.closest(".menu-container");
      const isTrigger = target.closest(".menu-trigger");
      if (!isMenu && !isTrigger) {
        setOpenMenuId(null);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [openMenuId]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    setIsSearching(searchQuery.trim() !== "");
    loadDriversForStatus(activeFilter, 1, searchQuery);
  };

  const handleClearSearch = () => {
    setSearchQuery("");
    setIsSearching(false);
  };

  const fetchDriverImagesForProfile = async (driverProfileId, status) => {
    if (!driverProfileId) return [];

    const loaders = {
      Pending: () => getRequestDrivers(1),
      Approved: () => getApprovedDrivers(1),
      Rejected: () => getSuspendedDrivers(1),
    };
    const load = loaders[status] ?? loaders.Pending;

    try {
      const res = await load();
      const list = driverListFromResponse(res);
      const match = list.find(
        (row) => Number(row.id) === Number(driverProfileId)
      );
      return Array.isArray(match?.images) ? match.images : [];
    } catch (err) {
      console.warn("driver images fetch failed", err);
      return [];
    }
  };

  const openDetailModal = async (driverRow) => {
    setDetailDriver(driverRow);
    setMaxWeightKg(driverRow.maxWeightKg === null || driverRow.maxWeightKg === undefined ? "" : String(driverRow.maxWeightKg));
    setMaxVolumeM3(driverRow.maxVolumeM3 === null || driverRow.maxVolumeM3 === undefined ? "" : String(driverRow.maxVolumeM3));
    setIsDetailModalOpen(true);
    setDetailChatMessages([]);
    setDetailChatError(null);
    setDetailChatLoading(true);
    setDetailBlockData(null);
    setDetailDriverImages(collectDriverImages(driverRow.raw));

    const driverProfileId = driverRow.driverId ?? driverRow.raw?.driver?.id ?? null;
    const driverStatus = driverRow.status ?? "Pending";

    try {
      const listImages = await fetchDriverImagesForProfile(
        driverProfileId,
        driverStatus
      );
      setDetailDriverImages(
        collectDriverImages(driverRow.raw, { images: listImages })
      );

      const [chatResult, blockResult] = await Promise.allSettled([
        getAdminUserChatHistory(driverRow.id, { per_page: 200 }),
        getAdminUserBlockList(driverRow.id),
      ]);

      if (chatResult.status === "fulfilled") {
        const list = chatResult.value?.data?.data?.data;
        setDetailChatMessages(Array.isArray(list) ? list : []);
      } else {
        console.warn("driver chat history fetch failed", chatResult.reason);
        setDetailChatError(
          chatResult.reason?.response?.data?.message ||
            chatResult.reason?.message ||
            "Could not load chat history."
        );
        setDetailChatMessages([]);
      }

      if (blockResult.status === "fulfilled") {
        const blockResp = blockResult.value?.data;
        if (blockResp?.status === "success" && blockResp?.data) {
          setDetailBlockData(blockResp.data);
        }
      } else {
        console.warn("driver block list fetch failed", blockResult.reason);
      }
    } finally {
      setDetailChatLoading(false);
    }
  };

  const closeDetailModal = () => {
    setIsDetailModalOpen(false);
    setDetailDriver(null);
    setDetailChatMessages([]);
    setDetailChatError(null);
    setDetailChatLoading(false);
    setDetailBlockData(null);
    setDetailDriverImages([]);
  };

  const detailDriverDocuments = useMemo(() => {
    return collectDriverImages(
      { images: detailDriverImages },
      detailDriver?.raw
    );
  }, [detailDriverImages, detailDriver]);

  const _getStatusBadge = (statusRaw) => {
    const status = (statusRaw || "").toLowerCase();
    let classes =
      "inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border";
    let label = statusRaw || "Unknown";
    let icon = null;

    if (status === "approved") {
      classes += " bg-green-50 text-green-700 border-green-100";
      label = "Approved";
      icon = <CheckCircle2 className="w-4 h-4" />;
    } else if (status === "pending") {
      classes += " bg-yellow-50 text-yellow-700 border-yellow-100";
      label = "Pending";
      icon = <Clock className="w-4 h-4" />;
    } else if (status === "rejected") {
      classes += " bg-red-50 text-red-700 border-red-100";
      label = "Rejected";
      icon = <XCircle className="w-4 h-4" />;
    } else {
      classes += " bg-gray-50 text-gray-700 border-gray-100";
    }

    return (
      <span className={classes}>
        {icon}
        {label}
      </span>
    );
  };

  // Get status classes for the dropdown pill
  const getStatusClasses = (status) => {
    switch (status) {
      case "Approved":
        return "bg-green-50 text-green-700 border border-green-200";
      case "Rejected":
        return "bg-red-50 text-red-700 border border-red-200";
      case "Pending":
      default:
        return "bg-yellow-50 text-yellow-700 border border-yellow-200";
    }
  };

  // Handle status selection from dropdown
  const handleStatusSelect = (driver, newStatus) => {
    if (!newStatus || driver.status === newStatus) return;
    
    if (!driver.driverId) {
      Swal.fire({
        icon: "warning",
        title: "Cannot update status",
        text: "This driver has no driver record yet.",
        confirmButtonColor: BRAND,
      });
      return;
    }

    changeStatusWithConfirm(driver, newStatus, newStatus);
  };

  // ------------ ADD DRIVER -------------
  const handleAddDriver = () => {
    setEditingDriver(null);
    setIsDriverModalOpen(true);
  };

  // ------------ STATUS CHANGE + NOTE (for reject) -------------
  const changeStatusWithConfirm = (row, newStatus, label) => {
    if (!row.driverId) {
      Swal.fire({
        icon: "warning",
        title: "Cannot update status",
        text: "This driver has no driver record yet.",
        confirmButtonColor: BRAND,
      });
      return;
    }

    promptAdminStatusChange({
      title: `Change driver status`,
      subjectLabel: row.name,
      newStatus: label,
      requireNote: true,
    }).then(async (dialog) => {
      if (!dialog) return;

      try {
        await updateDriverStatus(row.driverId, newStatus, dialog);

        // list + counts refresh
        await Promise.all([
          loadDriversForStatus(activeFilter, pageMeta.current_page, searchQuery),
          loadTabCounts(),
        ]);

        Swal.fire({
          toast: true,
          position: "top-end",
          icon: "success",
          title: `Driver marked as ${label}`,
          showConfirmButton: false,
          timer: 1800,
        });
      } catch (err) {
        console.error("Status update failed", err);
        Swal.fire({
          icon: "error",
          title: "Status update failed",
          text: "Please try again.",
          confirmButtonColor: BRAND,
        });
      }
    });
  };


  // ------------ DELETE -------------
  const handleDelete = async (driverId) => {
    const row = drivers.find((d) => d.id === driverId);
    if (!row) return;

    const result = await Swal.fire({
      title: "Delete driver?",
      text: `This will remove ${row.name} from the system. This action cannot be undone.`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonText: "Yes, delete",
      cancelButtonText: "Cancel",
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#6b7280",
    });

    if (!result.isConfirmed) return;

    try {
      Swal.showLoading();
      await axiosClient.delete(`/user/destroy/${driverId}`);
      Swal.close();

      Swal.fire({
        toast: true,
        position: "top-end",
        icon: "success",
        title: "Driver deleted successfully",
        showConfirmButton: false,
        timer: 1800,
      });

      // Refresh the list
      await Promise.all([
        loadDriversForStatus(activeFilter, pageMeta.current_page, searchQuery),
        loadTabCounts(),
      ]);
    } catch (err) {
      Swal.close();
      console.error("Delete driver failed", err);
      Swal.fire({
        icon: "error",
        title: "Delete failed",
        text: err?.response?.data?.message || err.message || "Could not delete driver",
        confirmButtonColor: BRAND,
      });
    }
  };

  // ------------ EDIT -------------
  const handleEdit = (row) => {
    setOpenMenuId(null);

    const mappedForModal = {
      ...row,
      carName: row.vehicleType || "",
      carModel: row.vehicleNumber || "",
      transportType: row.transportType || row.raw?.driver?.transport_type || "",
      location: row.raw?.driver?.location || row.location || "",
      zone: row.zone || row.raw?.driver?.zone || "",
      state: row.state || row.raw?.driver?.state || "",
      town: row.town || row.raw?.driver?.town || "",
      price: row.raw?.driver?.price ?? row.price ?? "",
      routeIds:
        row.routeIds ||
        row.raw?.driver?.routes?.map((r) => String(r.id)) ||
        [],
    };

    setEditingDriver(mappedForModal);
    setIsDriverModalOpen(true);
  };

  // Manual subscription upgrade for driver
  const handleManualUpgradeDriver = async (row) => {
    try {
      let plansToUse = driverPlans;

      if (!driverPlansLoaded) {
        Swal.fire({
          title: "Loading plans...",
          allowOutsideClick: false,
          showConfirmButton: false,
          didOpen: () => Swal.showLoading(),
        });
        try {
          const res = await getAllPlans({ for_user_type: "driver", status: "active" });
          const plans = res.data?.data || [];
          plansToUse = plans;
          setDriverPlans(plans);
          setDriverPlansLoaded(true);
          Swal.close();
        } catch (err) {
          console.error("Failed to load driver plans", err);
          Swal.close();
          Swal.fire({
            icon: "error",
            title: "Failed to load plans",
            text: err?.response?.data?.message || err.message || "Could not load driver plans.",
            confirmButtonColor: BRAND,
          });
          return;
        }
      }

      if (!plansToUse || !plansToUse.length) {
        Swal.fire({
          icon: "warning",
          title: "No plans available",
          text: "No active driver plans found. Please create a plan first.",
          confirmButtonColor: BRAND,
        });
        return;
      }

      const optionsHtml = plansToUse
        .map(
          (p) =>
            `<option value="${p.id}">${p.name} — ${p.price} ${p.currency} (${p.billing_period})</option>`
        )
        .join("");

      const { value: planId } = await Swal.fire({
        title: "Manual subscription upgrade",
        width: 480,
        html: `
          <div style="text-align:left;display:flex;flex-direction:column;gap:12px;font-size:13px;">
            <div>
              <label style="display:block;margin-bottom:4px;font-weight:600;color:#374151;">Select plan</label>
              <select id="swal-driver-plan" style="width:100%;box-sizing:border-box;padding:8px 10px;border-radius:8px;border:1px solid #d1d5db;font-size:13px;">
                <option value="">-- Choose a plan --</option>
                ${optionsHtml}
              </select>
            </div>
          </div>
        `,
        focusConfirm: false,
        showCancelButton: true,
        confirmButtonText: "Apply",
        cancelButtonText: "Cancel",
        preConfirm: () => {
          const el = document.getElementById("swal-driver-plan");
          const selected = el && "value" in el ? el.value : "";
          if (!selected) {
            Swal.showValidationMessage("Please select a plan.");
            return null;
          }
          return selected;
        },
      });

      if (!planId) return;

      Swal.fire({
        title: "Applying subscription...",
        allowOutsideClick: false,
        showConfirmButton: false,
        didOpen: () => Swal.showLoading(),
      });

      await manualAssignSubscription({
        user_id: row.id,
        subscription_plan_id: Number(planId),
      });

      Swal.close();

      Swal.fire({
        icon: "success",
        title: "Subscription upgraded",
        text: "Driver subscription updated successfully.",
        confirmButtonColor: BRAND,
      });

      await Promise.all([
        loadTabCounts(),
        loadDriversForStatus(activeFilter, pageMeta.current_page, searchQuery),
      ]);
    } catch (error) {
      console.error("manual-upgrade-driver error", error);
      Swal.close();
      Swal.fire({
        icon: "error",
        title: "Manual upgrade failed",
        text:
          error?.response?.data?.message ||
          error.message ||
          "Could not apply manual upgrade.",
        confirmButtonColor: BRAND,
      });
    }
  };

  // ------------ CREATE/EDIT DRIVER -------------
  const handleSaveDriver = async (modalData) => {
    try {
      const isEdit = !!modalData.id;
      
      Swal.fire({
        title: isEdit ? "Updating driver..." : "Creating driver...",
        allowOutsideClick: false,
        showConfirmButton: false,
        didOpen: () => Swal.showLoading(),
      });

      const formData = new FormData();
      
      // Only append non-empty values for edit mode
      if (modalData.name.trim()) formData.append("name", modalData.name);
      if (modalData.email.trim()) formData.append("email", modalData.email);
      if (modalData.phone.trim()) formData.append("phone", modalData.phone);
      if (modalData.password.trim()) formData.append("password", modalData.password);
      if (modalData.carName.trim()) formData.append("car_name", modalData.carName);
      if (modalData.carModel.trim()) {
        formData.append("number_plate", modalData.carModel.trim());
      }
      if (modalData.transportType?.trim()) {
        formData.append("transport_type", modalData.transportType.trim());
      }
      if (modalData.location?.trim()) formData.append("location", modalData.location.trim());
      if (modalData.zone?.trim()) formData.append("zone", modalData.zone.trim());
      if (modalData.state?.trim()) formData.append("state", modalData.state.trim());
      if (modalData.town?.trim()) formData.append("town", modalData.town.trim());
      if (modalData.price) formData.append("price", String(modalData.price));

      if (modalData.routeIds && modalData.routeIds.length > 0) {
        modalData.routeIds.forEach((id) => {
          formData.append("route_ids[]", String(id));
        });
      }

      if (modalData.files) {
        Array.from(modalData.files).forEach((file) => {
          formData.append("files[]", file);
        });
      }

      let resp;
      if (isEdit) {
        resp = await updateUserInfo(modalData.id, formData);
      } else {
        resp = await createDriver(formData);
      }

      Swal.close();

      await Promise.all([
        loadTabCounts(),
        loadDriversForStatus(activeFilter, pageMeta.current_page, searchQuery),
      ]);

      setIsDriverModalOpen(false);
      setEditingDriver(null);

      Swal.fire({
        icon: "success",
        title: resp.data?.message || (isEdit ? "Driver updated" : "Driver created"),
        confirmButtonColor: BRAND,
      });
    } catch (err) {
      console.error("save-driver error", err);
      Swal.close();

      const msg =
        err?.response?.data?.message ||
        err?.message ||
        (modalData.id ? "Failed to update driver." : "Failed to create driver.");

      Swal.fire({
        icon: "error",
        title: modalData.id ? "Update driver failed" : "Create driver failed",
        text: msg,
        confirmButtonColor: BRAND,
      });
    }
  };

  // ------------ PAGINATION -------------
  const handlePageChange = (direction) => {
    const { current_page, last_page } = pageMeta;
    let nextPage =
      direction === "next" ? current_page + 1 : current_page - 1;

    if (nextPage < 1 || nextPage > last_page) return;
    loadDriversForStatus(activeFilter, nextPage, searchQuery);
  };

  const fromIndex =
    pageMeta.total === 0
      ? 0
      : (pageMeta.current_page - 1) * pageMeta.per_page + 1;
  const toIndex =
    pageMeta.total === 0
      ? 0
      : Math.min(pageMeta.current_page * pageMeta.per_page, pageMeta.total);

  // ------------ RENDER -------------
  return (
    <>
      <div className="space-y-6 px-6 py-4">
        <AdminLocationFilterBar
          entity="driver"
          value={locationFilter}
          onChange={setLocationFilter}
        />
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={handleAddDriver}
              className="inline-flex items-center gap-2 px-6 py-3 
             bg-[#FF8C00] text-white rounded-lg 
             hover:bg-[#e57c00] transition-colors shadow-sm"
            >
              <Plus className="w-5 h-5" />
              <span className="text-sm font-semibold tracking-wide">
                ADD DRIVER
              </span>
            </button>
            <Link
              to="/driver-assignments"
              className="inline-flex items-center gap-2 px-4 py-3 text-sm font-semibold text-[#FF8C00] border border-[#FF8C00]/40 rounded-lg hover:bg-orange-50"
            >
              Assignments
            </Link>
          </div>
        </div>

        {/* Search Bar */}
        <div className="bg-white rounded-lg shadow-sm p-4 border border-gray-200">
          <form onSubmit={handleSearch} className="flex gap-3 items-center">
            <div className="flex-1 relative">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by name, email, phone number, vehicle, or transport type…"
                className="w-full px-4 py-2.5 pl-10 pr-10 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 transition-colors"
              />
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-gray-400" />
              
              {searchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600 transition-colors"
                >
                  <X className="w-5 h-5" />
                </button>
              )}
            </div>
          </form>

          {isSearching && (
            <div className="mt-3 text-sm text-gray-600">
              {loadingDrivers ? (
                <span className="flex items-center gap-2">
                  <svg className="animate-spin h-4 w-4 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                  </svg>
                  Searching...
                </span>
              ) : (
                <span>
                  Found <strong className="text-gray-900">{pageMeta.total}</strong> result{pageMeta.total !== 1 ? 's' : ''} for "<strong className="text-blue-600">{searchQuery}</strong>"
                </span>
              )}
            </div>
          )}
        </div>

        {/* Filter + Table */}
        <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
          {/* Tabs */}
          <div className="border-b border-gray-200">
            <div className="flex">
              {STATUS_TABS.map((tab) => (
                <button
                  key={tab}
                  onClick={() => setActiveFilter(tab)}
                  className={`flex-1 px-6 py-4 text-sm font-medium transition-colors ${activeFilter === tab
                      ? "bg-blue-50 text-blue-600 border-b-2 border-blue-600"
                      : "text-gray-600 hover:bg-gray-50"
                    }`}
                >
                  {tab === "All" ? "All Drivers" : tab}
                  <span className="ml-2 inline-flex items-center px-2 py-0.5 bg-gray-100 text-gray-700 rounded-full text-xs">
                    {loadingCounts ? "…" : tabTotals[tab] ?? 0}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Table */}
          {loadingDrivers ? (
            <p className="py-8 px-6 text-sm text-gray-500">
              Loading drivers...
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 border-b border-gray-200">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Date
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Driver Details
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Vehicle Info
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Transport type
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        License Number
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Number of Routes
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Status & Actions
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        View
                      </th>
                      <th className="px-6 py-3 text-right text-xs font-semibold text-gray-700 uppercase tracking-wide">
                        Menu
                      </th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-gray-200">
                    {drivers.map((driver) => (
                      <tr
                        key={driver.id}
                        className="hover:bg-gray-50 transition-colors"
                      >
                        {/* Date */}
                        <td className="px-6 py-4 text-sm text-gray-600 whitespace-nowrap">
                          {driver.joinedDate
                            ? new Date(
                              driver.joinedDate
                            ).toLocaleDateString()
                            : "-"}
                        </td>

                        {/* Driver details */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600 text-sm font-semibold">
                              {driver.name?.charAt(0)?.toUpperCase() || "D"}
                            </div>
                            <div>
                              <p className="text-sm font-semibold text-gray-900">
                                {driver.name}
                              </p>
                              <p className="text-sm text-gray-500">
                                {driver.email || "-"}
                              </p>

                              {driver.status === "Rejected" &&
                                driver.rejectionReason && (
                                  <div className="mt-1 flex items-start gap-1">
                                    <Info className="w-4 h-4 text-red-500 mt-0.5 flex-shrink-0" />
                                    <p className="text-xs text-red-600">
                                      {driver.rejectionReason}
                                    </p>
                                  </div>
                                )}
                            </div>
                          </div>
                        </td>

                        {/* Vehicle Info */}
                        <td className="px-6 py-4">
                          <div>
                            <div className="flex items-center gap-2">
                              <CarFront className="w-4 h-4 text-gray-500" />
                              <p className="text-sm font-medium text-gray-900">
                                {driver.vehicleType}
                              </p>
                            </div>
                            <p className="text-sm text-gray-500">
                              {driver.vehicleNumber}
                            </p>
                          </div>
                        </td>

                        {/* Transport type */}
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="inline-flex items-center rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-800">
                            {driver.transportTypeLabel}
                          </span>
                        </td>

                        {/* License Number */}
                        <td className="px-6 py-4 text-sm text-gray-600">
                          {driver.licenseNumber}
                        </td>

                        {/* Number of Routes */}
                        <td className="px-6 py-4 text-sm text-gray-600">
                          {driver.numberOfRoutes}
                        </td>

                        {/* Status & Actions */}
                        <td className="px-6 py-4">
                          <div className="flex items-center gap-3">
                            <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium ${getStatusClasses(driver.status)}`}>
                              {driver.status === 'Approved' && <CheckCircle2 className="w-4 h-4" />}
                              {driver.status === 'Rejected' && <XCircle className="w-4 h-4" />}
                              {driver.status === 'Pending' && <Clock className="w-4 h-4" />}
                              {driver.status}
                            </span>

                            <select
                              value={driver.status}
                              onChange={(e) => handleStatusSelect(driver, e.target.value)}
                              className="border border-gray-300 rounded-md text-sm px-2 py-1 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
                            >
                              <option value="Pending">Pending</option>
                              <option value="Approved">Approved</option>
                              <option value="Rejected">Rejected</option>
                            </select>
                          </div>
                        </td>

                        {/* View details */}
                        <td className="px-6 py-4">
                          <button
                            type="button"
                            onClick={() => openDetailModal(driver)}
                            className="inline-flex items-center gap-2 rounded-lg border border-[#FF8C00]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#FF8C00] shadow-sm hover:bg-[#FF8C00] hover:text-white hover:shadow transition-colors"
                          >
                            View Details
                          </button>
                        </td>

                        {/* Menu */}
                        <td className="px-6 py-4 relative">
                          <div className="flex items-center justify-end">
                            <button
                              onClick={() =>
                                setOpenMenuId(
                                  openMenuId === driver.id ? null : driver.id
                                )
                              }
                              className="menu-trigger p-2 text-gray-400 hover:text-gray-600 hover:bg-gray-100 rounded-lg transition-colors"
                              type="button"
                            >
                              <MoreVertical className="w-5 h-5" />
                            </button>
                          </div>

                          {openMenuId === driver.id && (
                            <div className="menu-container absolute right-6 top-11 bg-white border border-gray-200 rounded-lg shadow-lg z-50 min-w-[160px]">
                              <button
                                type="button"
                                onClick={() => handleEdit(driver)}
                                className="w-full px-4 py-2 text-left text-sm text-gray-700 hover:bg-gray-50 flex items-center gap-2 rounded-t-lg"
                              >
                                <Edit3 className="w-4 h-4" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => handleManualUpgradeDriver(driver)}
                                className="w-full px-4 py-2 text-left text-sm text-blue-600 hover:bg-blue-50 flex items-center gap-2"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                                Manual subscription
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDelete(driver.id)}
                                className="w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50 flex items-center gap-2 rounded-b-lg"
                              >
                                <Trash2 className="w-4 h-4" />
                                Delete
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {drivers.length === 0 && !loadingDrivers && (
                <div className="text-center py-12">
                  <p className="text-sm text-gray-500">No drivers found.</p>
                </div>
              )}

              {/* Pagination footer */}
              <div className="flex items-center justify-between px-6 py-4 border-top border-gray-100 border-t">
                <p className="text-xs text-gray-500">
                  Showing {fromIndex} to {toIndex} of {pageMeta.total} drivers
                </p>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-gray-500">
                    Page {pageMeta.current_page} of {pageMeta.last_page}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handlePageChange("prev")}
                      disabled={
                        loadingDrivers || pageMeta.current_page <= 1
                      }
                      className={`px-3 py-1 text-xs rounded-md border ${loadingDrivers || pageMeta.current_page <= 1
                          ? "text-gray-400 border-gray-200 cursor-not-allowed"
                          : "text-gray-700 border-gray-300 hover:bg-gray-50"
                        }`}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => handlePageChange("next")}
                      disabled={
                        loadingDrivers ||
                        pageMeta.current_page >= pageMeta.last_page
                      }
                      className={`px-3 py-1 text-xs rounded-md border ${loadingDrivers ||
                          pageMeta.current_page >= pageMeta.last_page
                          ? "text-gray-400 border-gray-200 cursor-not-allowed"
                          : "text-gray-700 border-gray-300 hover:bg-gray-50"
                        }`}
                    >
                      Next
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Create / Edit Driver Modal */}
      {isDriverModalOpen && (
        <DriverModal
          driver={editingDriver}
          routes={routes}
          onSave={handleSaveDriver}
          onClose={() => {
            setIsDriverModalOpen(false);
            setEditingDriver(null);
          }}
        />
      )}

      {/* Driver Details Modal */}
      {isDetailModalOpen && detailDriver && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/40"
          onClick={closeDetailModal}
        >
          <div
            className="bg-white rounded-xl shadow-2xl max-w-2xl w-full mx-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200">
              <h2 className="text-lg font-bold text-gray-900">
                Driver Details
              </h2>
              <button
                type="button"
                onClick={closeDetailModal}
                className="px-3 py-1.5 text-sm font-semibold rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>

            <div className="px-6 py-4 space-y-6">
              {/* Header with avatar */}
              <div className="flex items-start gap-4">
                <div className="w-14 h-14 rounded-full bg-blue-100 text-blue-600 flex items-center justify-center text-lg font-bold">
                  {detailDriver.name?.charAt(0)?.toUpperCase() || "D"}
                </div>
                <div className="flex-1">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-base font-semibold text-gray-900">
                        {detailDriver.name}
                      </p>
                      <p className="text-sm text-gray-600">
                        {detailDriver.email || "-"}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-3 text-xs text-gray-600">
                        <span>
                          Status:{" "}
                          <span className="font-semibold">
                            {detailDriver.status}
                          </span>
                        </span>
                        <span>
                          Joined:{" "}
                          <span className="font-semibold">
                            {detailDriver.joinedDate
                              ? new Date(
                                  detailDriver.joinedDate
                                ).toLocaleString()
                              : "-"}
                          </span>
                        </span>
                      </div>
                    </div>
                    <div className="text-right text-xs text-gray-600">
                      <div className="font-medium text-gray-500">
                        User ID
                      </div>
                      <div className="font-semibold text-gray-900">
                        {detailDriver.id}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Profile meta */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3">
                  Profile
                </h3>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-gray-500">Phone</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.phone || "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Language</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.language || "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Is Online</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.isOnline ? "Yes" : "No"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Last Seen</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.lastSeen || "-"}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">
                      Current Subscription Plan
                    </div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.subscriptionPlanName || "-"}
                    </div>
                    {detailDriver.subscriptionExpiresAt && (
                      <div className="text-xs text-gray-500 mt-1">
                        Expires:{" "}
                        {new Date(
                          detailDriver.subscriptionExpiresAt
                        ).toLocaleDateString()}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Vehicle info */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3">
                  Vehicle Info
                </h3>
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <div className="text-xs text-gray-500">Vehicle</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.vehicleType}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Model</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.vehicleNumber}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Transport type</div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.transportTypeLabel}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">
                      License Number
                    </div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.licenseNumber}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">
                      Number of Routes
                    </div>
                    <div className="font-semibold text-gray-900">
                      {detailDriver.numberOfRoutes}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Max weight (kg)</div>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={maxWeightKg}
                      onChange={(e) => setMaxWeightKg(e.target.value)}
                      placeholder="No limit"
                      className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                    />
                  </div>
                  <div>
                    <div className="text-xs text-gray-500">Max volume (m3)</div>
                    <input
                      type="number"
                      min="0"
                      step="0.001"
                      value={maxVolumeM3}
                      onChange={(e) => setMaxVolumeM3(e.target.value)}
                      placeholder="No limit"
                      className="mt-1 w-full rounded-md border border-gray-300 px-2 py-1 text-sm"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingCapacity || !detailDriver.driverId}
                  onClick={async () => {
                    if (!detailDriver.driverId) return;
                    try {
                      setSavingCapacity(true);
                      const payload = {
                        max_weight_kg: maxWeightKg === "" ? null : Number(maxWeightKg),
                        max_volume_m3: maxVolumeM3 === "" ? null : Number(maxVolumeM3),
                      };
                      await updateDriverVehicleCapacity(detailDriver.driverId, payload);
                      const next = {
                        ...detailDriver,
                        maxWeightKg: payload.max_weight_kg ?? "",
                        maxVolumeM3: payload.max_volume_m3 ?? "",
                      };
                      setDetailDriver(next);
                      setDrivers((rows) =>
                        rows.map((row) => (row.id === next.id ? { ...row, ...next } : row))
                      );
                      Swal.fire({
                        icon: "success",
                        title: "Vehicle capacity saved",
                        timer: 1400,
                        showConfirmButton: false,
                      });
                    } catch (err) {
                      Swal.fire({
                        icon: "error",
                        title: "Could not save vehicle capacity",
                        text: err?.response?.data?.message || err?.message || "",
                      });
                    } finally {
                      setSavingCapacity(false);
                    }
                  }}
                  className="mt-4 rounded-lg bg-[#FF8C00] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  {savingCapacity ? "Saving..." : "Save capacity"}
                </button>
              </div>

              {/* Documents / license uploads (driver.images or request-driver images[]) */}
              <div>
                <h3 className="text-sm font-semibold text-gray-900 mb-3">
                  Documents ({detailDriverDocuments.length})
                </h3>
                {detailDriverDocuments.length === 0 ? (
                  <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-6 text-center text-sm text-gray-500">
                    No documents uploaded for this driver.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {detailDriverDocuments.map((doc) => {
                      const url = doc.image_path;
                      const isPdf = isPdfDocument(url);
                      return (
                        <div
                          key={doc.id ?? url}
                          className="overflow-hidden rounded-lg border border-gray-200 bg-gray-50"
                        >
                          {isPdf ? (
                            <iframe
                              title="Driver document"
                              src={url}
                              className="h-64 w-full border-0 bg-white"
                            />
                          ) : (
                            <img
                              src={url}
                              alt="Driver document"
                              className="h-52 w-full object-contain bg-white"
                            />
                          )}
                          <div className="flex items-center justify-between px-3 py-2 text-xs">
                            <span className="text-gray-600">
                              {isPdf ? "PDF document" : "Image"}
                            </span>
                            <a
                              href={url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-semibold text-[#FF8C00] hover:underline"
                            >
                              Open
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <AdminFollowPanel
                userId={detailDriver?.id}
                variant="followers"
                initialData={{
                  following_count: 0,
                  followers_count: detailDriver?.followers_count,
                  following: [],
                  followers: detailDriver?.followers,
                }}
                brandColor={BRAND}
              />

              <AdminChatHistoryPanel
                subjectUserId={detailDriver?.id}
                messages={detailChatMessages}
                loading={detailChatLoading}
                error={detailChatError}
                brandColor={BRAND}
                outgoingLabel="Driver"
                blockData={detailBlockData}
              />
            </div>

            <div className="px-6 py-4 border-t border-gray-200 flex justify-end">
              <button
                type="button"
                onClick={closeDetailModal}
                className="px-4 py-2 text-sm font-semibold rounded-lg border border-gray-200 text-gray-700 hover:bg-gray-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default DriverManagement;
