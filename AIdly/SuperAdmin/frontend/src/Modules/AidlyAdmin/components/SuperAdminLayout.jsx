import React from "react";
import SuperAdminSidebar from "./SuperAdminSidebar";
import SuperAdminHeader from "./SuperAdminHeader";

const SuperAdminLayout = ({ children }) => {
  return (
    <div className="flex min-h-screen bg-[#F8FAF9]">

      <SuperAdminSidebar />

      <div className="flex-1 min-w-0 flex flex-col">

        <SuperAdminHeader />

        <main className="flex-1 p-6">
          {children}
        </main>

      </div>
    </div>
  );
};

export default SuperAdminLayout;