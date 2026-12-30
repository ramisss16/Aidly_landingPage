const userRepository = require("./user.repository");

const publicFields = [
  "userId",
  "name",
  "email",
  "role",
  "organization",
  "status",
];

function toPublicUser(user) {
  if (!user) return null;
  return Object.fromEntries(
    publicFields.map((field) => [field, user[field] ?? ""])
  );
}

function createUserService(repository = userRepository) {
  return {
    async getOverview() {
      const users = await repository.findAll();
      const activeUsers = users.filter((user) => user.status === "Active").length;
      const verifiedUsers = users.filter((user) => user.verified === true).length;

      return {
        totalUsers: users.length,
        activeUsers,
        verifiedUsers,
        pendingVerification: users.length - verifiedUsers,
      };
    },

    async listUsers({ page, limit, search, role }) {
      const normalizedSearch = search.toLocaleLowerCase();
      const filteredUsers = (await repository.findAll()).filter((user) => {
        const matchesSearch =
          !normalizedSearch ||
          user.name.toLocaleLowerCase().includes(normalizedSearch) ||
          user.email.toLocaleLowerCase().includes(normalizedSearch);
        const matchesRole = !role || user.role === role;
        return matchesSearch && matchesRole;
      });

      const totalRecords = filteredUsers.length;
      const start = (page - 1) * limit;
      return {
        users: filteredUsers
          .slice(start, start + limit)
          .map(toPublicUser),
        pagination: {
          totalRecords,
          totalPages: Math.ceil(totalRecords / limit),
          currentPage: page,
          limit,
        },
      };
    },

    async getUserDetails(userId) {
      return toPublicUser(await repository.findById(userId));
    },
  };
}

module.exports = createUserService();
module.exports.createUserService = createUserService;
