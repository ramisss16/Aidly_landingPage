const users = [
  {
    userId: "user_1001",
    name: "Aarav Sharma",
    email: "aarav.sharma@example.test",
    role: "Admin",
    organization: "Aidly Platform",
    status: "Active",
    verified: true,
  },
  {
    userId: "user_1002",
    name: "Mira Kapoor",
    email: "mira.kapoor@example.test",
    role: "Doctor",
    organization: "CityCare Clinic",
    status: "Active",
    verified: true,
  },
  {
    userId: "user_1003",
    name: "Kabir Verma",
    email: "kabir.verma@example.test",
    role: "Patient",
    organization: "Northstar Medical Center",
    status: "Inactive",
    verified: false,
  },
  {
    userId: "user_1004",
    name: "Anaya Singh",
    email: "anaya.singh@example.test",
    role: "Nurse",
    organization: "CityCare Clinic",
    status: "Active",
    verified: false,
  },
  {
    userId: "user_1005",
    name: "Rohan Mehta",
    email: "rohan.mehta@example.test",
    role: "Doctor",
    organization: "Northstar Medical Center",
    status: "Active",
    verified: true,
  },
  {
    userId: "user_1006",
    name: "Isha Patel",
    email: "isha.patel@example.test",
    role: "Patient",
    organization: "Green Valley Hospital",
    status: "Active",
    verified: true,
  },
  {
    userId: "user_1007",
    name: "Dev Malhotra",
    email: "dev.malhotra@example.test",
    role: "Admin",
    organization: "Aidly Platform",
    status: "Inactive",
    verified: false,
  },
  {
    userId: "user_1008",
    name: "Tara Nair",
    email: "tara.nair@example.test",
    role: "Nurse",
    organization: "Green Valley Hospital",
    status: "Active",
    verified: true,
  },
];

const cloneUser = (user) => ({ ...user });

const findAll = async () => users.map(cloneUser);

const findById = async (userId) => {
  const user = users.find((item) => item.userId === userId);
  return user ? cloneUser(user) : null;
};

module.exports = { findAll, findById };
