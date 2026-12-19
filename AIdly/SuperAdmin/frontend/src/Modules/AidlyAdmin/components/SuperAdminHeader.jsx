import React from "react";
import { Search, Bell, UserRound, ChevronDown } from "lucide-react";
import AidlyLogo from "../../../assets/Aidly.jpg";

const SuperAdminHeader = () => {
  return (
    <header className="flex items-center justify-between gap-5 px-6 py-4 bg-white">

      <img
        src={AidlyLogo}
        alt="Aidly"
        className="h-14 w-auto object-contain"
      />

      <div className="flex items-center gap-2 bg-[#E1EFF7] rounded-md px-3 py-2 w-[45%]">
        <Search size={17} className="text-gray-500" />

        <input
          type="text"
          placeholder="Search users, hospitals, services..."
          className="bg-transparent outline-none w-full text-sm"
        />
      </div>

      <div className="flex items-center gap-5 text-[#174D3B]">
        <Bell size={20} />

        <button className="flex items-center gap-2 text-sm font-medium">
          <UserRound size={18} />
          Admin Profile
          <ChevronDown size={15} />
        </button>
      </div>

    </header>
  );
};

export default SuperAdminHeader;