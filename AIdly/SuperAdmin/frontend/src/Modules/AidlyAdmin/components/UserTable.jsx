
import React from "react";
import { Eye, Pencil, Ban, UserRound } from "lucide-react";

const UserTable = ({ users, onView, onEdit, onDisable }) => {
  return (
    <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-hidden">
      <div className="overflow-x-auto">
        <table className="w-full text-left">
          <thead className="bg-gray-50 border-b border-gray-200">
            <tr>
              {["S.No.", "Name", "Email", "Role", "Organization", "Status", "Actions"].map(
                (heading) => (
                  <th
                    key={heading}
                    className="px-4 py-3 text-sm font-semibold text-gray-800 whitespace-nowrap"
                  >
                    {heading}
                  </th>
                )
              )}
            </tr>
          </thead>

          <tbody className="divide-y divide-gray-100">
            {users.length === 0 ? (
              <tr>
                <td colSpan="7" className="text-center py-10 text-gray-500">
                  No users found.
                </td>
              </tr>
            ) : (
              users.map((user, index) => (
                <tr key={user.id} className="hover:bg-gray-50">
                  <td className="px-5 py-4 text-sm">{index + 1}</td>
                  <td className="px-5 py-4 text-sm font-semibold text-gray-800 whitespace-nowrap">
                   <div className="flex items-center gap-3">
                     <div className="w-8 h-8 rounded-full bg-[#DCEEE8] flex items-center justify-center">
                        <UserRound size={17} className="text-[#65A99B]" />
                   </div>
                  <span>{user.name}</span>
                </div>
             </td>
                  <td className="px-5 py-4 text-sm text-gray-600">
                    {user.email}
                  </td>
                  <td className="px-5 py-4 text-sm">{user.role}</td>
                  <td className="px-5 py-4 text-sm">
                    {user.organization}
                  </td>
                  <td className="px-5 py-4">
                    <span
                      className={`px-3 py-1 rounded-full text-xs font-semibold ${
                        user.status === "Active"
                          ?"bg-[#DDEBD8] text-[#39734D]"
                          :"bg-[#F2EBD9] text-[#92783C]"
                      }`}
                    >
                      {user.status}
                    </span>
                  </td>

                  <td className="px-5 py-4">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => onView(user)}
                        title="View"
                        className="p-1 text-gray-900 hover:text-green-600"
                      >
                        <Eye size={17} />
                      </button>

                      <button
                        onClick={() => onEdit(user)}
                        title="Edit"
                        className="p-1 text-gray-900 hover:text-green-600"
                      >
                        <Pencil size={17} />
                      </button>

                      <button
                        onClick={() => onDisable(user)}
                        title="Disable"
                        className="p-1 text-gray-900 hover:text-red-600"
                      >
                        <Ban size={17} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default UserTable;
