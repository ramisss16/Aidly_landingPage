import React from "react";

const UserOverview = ({ users = [] }) => {
  const stats = [
    {
      title: "Total Users",
      value: users.length,
    },
    {
      title: "Active Users",
      value: users.filter((u) => u.status === "Active").length,
    },
    {
      title: "Verified Users",
      value: users.filter((u) => u.verified).length,
    },
    {
      title: "Pending Verification",
      value: users.filter((u) => !u.verified).length,
    },
  ];

  return (
    <div className="mb-7">
      <h3 className="text-xs text-gray-500 mb-3">
        USER OVERVIEW
      </h3>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-5">
        {stats.map((item) => (
          <div
            key={item.title}
            className="bg-gradient-to-r from-[#d2e9df] to-[#e8efeb] rounded-md p-5"
          >
            <p className="text-xs font-medium text-[#234c40]">
              {item.title}
            </p>

            <h2 className="text-2xl font-bold text-[#173e34] mt-3">
              {item.value.toLocaleString()}
            </h2>
          </div>
        ))}
      </div>
    </div>
  );
};

export default UserOverview;
