const assert = require("node:assert/strict");
const test = require("node:test");
const { PROVIDER_TYPES } = require("./verification.constants");
const { buildVerificationApplication } = require("./verification.applicant");
const {
  validateListQuery,
  validateReviewBody,
} = require("./verification.validation");

test("builds a pending verification application for every supported profile type", () => {
  const applicant = {
    _id: "profile-id",
    name: "Ravi Doctor",
    adminName: "Ravi",
    clinicName: "A Clinic",
    hospitalname: "A Hospital",
    ownerName: "Ravi Owner",
    driverName: "Ravi Driver",
    storeName: "A Store",
    email: "ravi@example.test",
    phone: "1234567890",
    phoneNumber: "1234567890",
    specialization: "Cardiology",
    doctorId: "DOC-123",
    managerId: "MGN-123",
    receptionistId: "REC-123",
    privateAmbulanceId: "AMB-123",
    hospitalAmbulanceId: "HAMB-123",
    medicalStoreId: "MST-123",
    patientId: "PAT-123",
    rcNumber: "RC-123",
    vehicleModel: "Van",
    vehicleNumber: "VEH-123",
    vehicleRegistrationLicenseNumber: "REG-123",
    gstnumber: "GST-123",
    licenseNumber: "LIC-123",
    mobile1: "1234567890",
    clinicId: "clinic-id",
    firstName: "Ravi",
    lastName: "Test",
    crew: { operatorMobile: "1234567890" },
    photo: "https://files.example.test/photo.png",
    documents: { regCertificate: "https://files.example.test/registration.pdf" },
  };

  for (const providerType of PROVIDER_TYPES) {
    const application = buildVerificationApplication(providerType, applicant);
    assert.equal(application.providerType, providerType);
    assert.equal(application.applicantId, "profile-id");
    assert.equal(application.status, "pending");
    assert.ok(Array.isArray(application.documents));
    assert.deepEqual(validateListQuery({ providerType }).errors, []);
  }
});

test("supports profiles without email and maps their applicant details", () => {
  const application = buildVerificationApplication("patient", {
    _id: "patient-id",
    patientId: "PAT-123",
    firstName: "Asha",
    lastName: "Rao",
    phone: "9876543210",
  });

  assert.equal(application.applicantName, "Asha Rao");
  assert.equal(application.email, "");
  assert.equal(application.registrationNumber, "PAT-123");
});

test("uses a stable profile identifier when a legacy profile has no name", () => {
  const application = buildVerificationApplication("online-doctor", {
    _id: "legacy-profile-id",
    doctorId: "ODC-123",
  });

  assert.equal(application.applicantName, "ODC-123");
});

test("includes persisted doctor and ambulance license documents", () => {
  const doctor = buildVerificationApplication("doctor", {
    _id: "doctor-id",
    name: "Ravi Doctor",
    qualificationCertificate: "https://files.example.test/qualification.pdf",
  });
  const ambulance = buildVerificationApplication("private-ambulance", {
    _id: "ambulance-id",
    ownerName: "Ravi Owner",
    driverLicense: "https://files.example.test/license.pdf",
  });

  assert.equal(doctor.documents[0].url, "https://files.example.test/qualification.pdf");
  assert.ok(ambulance.documents.some((document) => document.type === "Driver license"));
});

test("rejects unsupported provider types and unsaved profiles", () => {
  assert.throws(
    () => buildVerificationApplication("appointment", { _id: "record-id" }),
    /Unsupported verification provider type/
  );
  assert.throws(
    () => buildVerificationApplication("doctor", { name: "Unsaved" }),
    /saved applicant profile/
  );
});

test("validates date filters and empty review bodies as client errors", () => {
  const invalidList = validateListQuery({ fromDate: "not-a-date" });
  assert.ok(invalidList.errors.some((error) => error.includes("fromDate")));

  const invalidReview = validateReviewBody(undefined);
  assert.ok(invalidReview.errors.some((error) => error.includes("status")));
  assert.ok(
    validateReviewBody({ status: "rejected" }).errors.some((error) =>
      error.includes("rejectionReason")
    )
  );
});
