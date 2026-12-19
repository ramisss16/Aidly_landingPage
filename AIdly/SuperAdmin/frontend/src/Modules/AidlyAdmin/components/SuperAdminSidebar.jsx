import React from "react";
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard, Users, ShieldCheck,
  Settings2, CreditCard, Building2,
  Stethoscope, Plus, Ambulance,
  Truck, Pill, HeartHandshake
} from "lucide-react";

const menuItems = [
  { name: "Dashboard", icon: LayoutDashboard, path: "dashboard" },
  { name: "User & Access", icon: Users, path: "users" },
  { name: "Verification Management", icon: ShieldCheck },
  { name: "Operational Management", icon: Settings2 },
  { name: "Financial Management", icon: CreditCard },
  { name: "Hospital/Clinic Management", icon: Building2 },
  { name: "Doctor Management", icon: Stethoscope },
  { name: "Nurse Management", icon: Plus },
  { name: "Ambulance Partners", icon: Ambulance },
  { name: "Ambulance Drivers", icon: Truck },
  { name: "Pharmacy Management", icon: Pill },
  { name: "Caregiver Management", icon: HeartHandshake },
];

const SuperAdminSidebar = () => {
  return (
    <aside className="w-[240px] min-h-screen shrink-0 bg-gradient-to-b from-[#07583D] to-[#062F22] text-white p-3">
      <nav className="space-y-2">
        {menuItems.map(({ name, icon: Icon, path }) => {
          const content = (
            <>
              <Icon size={18} className="shrink-0" />
              <span>{name}</span>
            </>
          );

          const style =
            "flex items-center gap-3 px-3 py-3 rounded-md text-sm font-medium";

          return path ? (
            <NavLink
              key={name}
              to={`/admin/${path}`}
              className={({ isActive }) =>
                `${style} ${isActive
                  ? "bg-[#35B526]"
                  : "hover:bg-white/10"}`
              }
            >
              {content}
            </NavLink>
          ) : (
            <div key={name} className={style}>
              {content}
            </div>
          );
        })}
      </nav>
    </aside>
  );
};

export default SuperAdminSidebar;