
import React, { useMemo, useState } from "react";
import SuperAdminLayout from "../components/SuperAdminLayout";
import UserOverview from "../components/UserOverview";
import UserFilters from "../components/UserFilters";
import UserTable from "../components/UserTable";
import Pagination from "../components/Pagination";

const initialUsers = [];

const UserAccess = () => {
  const [users, setUsers] = useState(initialUsers);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("All");
  const [status, setStatus] = useState("All");
  const [page, setPage] = useState(1);

  const pageSize = 5;

  const filteredUsers = useMemo(() => {
    return users.filter((user) => {
      const matchesSearch =
        user.name.toLowerCase().includes(search.toLowerCase()) ||
        user.email.toLowerCase().includes(search.toLowerCase());

      const matchesRole = role === "All" || user.role === role;
      const matchesStatus = status === "All" || user.status === status;

      return matchesSearch && matchesRole && matchesStatus;
    });
  }, [users, search, role, status]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredUsers.length / pageSize)
  );

  const currentUsers = filteredUsers.slice(
    (page - 1) * pageSize,
    page * pageSize
  );

  const handleDisable = (selectedUser) => {
    const confirmed = window.confirm(
      `Are you sure you want to disable ${selectedUser.name}?`
    );

    if (!confirmed) return;

    setUsers((previous) =>
      previous.map((user) =>
        user.id === selectedUser.id
          ? { ...user, status: "Inactive" }
          : user
      )
    );
  };

  const handleView = (user) => {
    alert(`User: ${user.name}\nEmail: ${user.email}`);
  };

  const handleEdit = (user) => {
    const newName = window.prompt("Enter user name:", user.name);

    if (newName && newName.trim()) {
      setUsers((previous) =>
        previous.map((item) =>
          item.id === user.id
            ? { ...item, name: newName.trim() }
            : item
        )
      );
    }
  };

  const handleFilterChange = (setter) => (value) => {
    setter(value);
    setPage(1);
  };

  return (
    <SuperAdminLayout>
      <div className="max-w-[1200px] mx-auto">
        <div className="mb-7">
          <h1 className="text-2xl font-bold text-gray-800">
            User & Access
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Manage platform users, roles and access permissions.
          </p>
        </div>

        <UserOverview users={users} />

        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-bold text-gray-800">
            All Users
          </h2>
          <span className="text-sm text-gray-500">
            {filteredUsers.length} users found
          </span>
        </div>

        <UserFilters
          search={search}
          setSearch={handleFilterChange(setSearch)}
          role={role}
          setRole={handleFilterChange(setRole)}
          status={status}
          setStatus={handleFilterChange(setStatus)}
        />

        <UserTable
          users={currentUsers}
          onView={handleView}
          onEdit={handleEdit}
          onDisable={handleDisable}
        />

        <div className="flex justify-between items-center mt-5">
          <p className="text-xs text-gray-500">
            Showing {filteredUsers.length === 0 ? 0 : (page - 1) * pageSize + 1}
            {" - "}
            {Math.min(page * pageSize, filteredUsers.length)}
            {" of "}
            {filteredUsers.length} users
          </p>

          <Pagination
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
          />
        </div>
      </div>
    </SuperAdminLayout>
  );
};

export default UserAccess;
