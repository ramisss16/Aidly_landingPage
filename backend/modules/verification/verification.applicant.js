const { PROVIDER_TYPES, VERIFICATION_STATUS } = require("./verification.constants");

const applicantTypes = {
  doctor: {
    name: (applicant) => applicant.name,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phone,
    organization: (applicant) => applicant.clinicId,
    specialty: (applicant) => applicant.specialization,
    registrationNumber: (applicant) => applicant.doctorId,
    documents: [
      ["photo", "Photo"],
      ["aadhaarDocument", "Aadhaar"],
      ["panDocument", "PAN"],
      ["experienceCertificate", "Experience certificate"],
      ["qualificationCertificate", "Qualification certificate"],
      ["licenseCertificate", "License certificate"],
    ],
  },
  "online-doctor": {
    name: (applicant) => applicant.name,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phone,
    specialty: (applicant) => applicant.specialization,
    registrationNumber: (applicant) => applicant.doctorId,
    documents: [
      ["photo", "Photo"],
      ["aadhaarDocument", "Aadhaar"],
      ["panDocument", "PAN"],
      ["experienceCertificate", "Experience certificate"],
      ["licenseCertificate", "License certificate"],
    ],
  },
  hospital: {
    name: (applicant) => applicant.hospitalname,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.mobile1,
    organization: (applicant) => applicant.hospitalname,
    registrationNumber: (applicant) => applicant.gstnumber,
    documents: [
      ["documents.regCertificate", "Registration certificate"],
      ["documents.gstPan", "GST/PAN"],
      ["documents.addressProof", "Address proof"],
    ],
  },
  clinic: {
    name: (applicant) => applicant.adminName || applicant.clinicName,
    email: (applicant) => applicant.clinicEmail || applicant.email,
    phone: (applicant) => applicant.phone,
    organization: (applicant) => applicant.clinicName,
    registrationNumber: (applicant) => applicant.licenseNumber,
    documents: [
      ["licenseDocument", "License"],
      ["aadhaarDocument", "Aadhaar"],
      ["panDocument", "PAN"],
      ["clinicLogo", "Clinic logo"],
    ],
  },
  "medical-store": {
    name: (applicant) => applicant.ownerName,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phone,
    organization: (applicant) => applicant.storeName,
    registrationNumber: (applicant) =>
      applicant.gstnumber || applicant.licenseNumber || applicant.medicalStoreId,
    documents: [
      ["licenseDocument", "License"],
      ["storeLogo", "Store logo"],
    ],
  },
  "private-ambulance": {
    name: (applicant) => applicant.ownerName,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phoneNumber,
    organization: (applicant) => applicant.vehicleNumber,
    registrationNumber: (applicant) =>
      applicant.vehicleRegistrationLicenseNumber || applicant.privateAmbulanceId,
    documents: [
      ["driverPhoto", "Driver photo"],
      ["driverIdProof", "Driver ID"],
      ["vehicleRegistrationCertificate", "Vehicle registration"],
      ["vehiclePhoto", "Vehicle photo"],
      ["driverLicense", "Driver license"],
    ],
  },
  "hospital-ambulance": {
    name: (applicant) => applicant.driverName,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phoneNumber,
    organization: (applicant) => applicant.hospitalName,
    registrationNumber: (applicant) =>
      applicant.vehicleRegistrationLicenseNumber || applicant.hospitalAmbulanceId,
    documents: [
      ["driverPhoto", "Driver photo"],
      ["driverIdProof", "Driver ID"],
      ["vehicleRegistrationCertificate", "Vehicle registration"],
      ["vehiclePhoto", "Vehicle photo"],
      ["driverLicense", "Driver license"],
    ],
  },
  ambulance: {
    name: (applicant) => applicant.ownerName,
    phone: (applicant) => applicant.crew?.operatorMobile,
    organization: (applicant) => applicant.vehicleModel,
    registrationNumber: (applicant) => applicant.rcNumber,
  },
  patient: {
    name: (applicant) =>
      [applicant.firstName, applicant.lastName].filter(Boolean).join(" "),
    phone: (applicant) => applicant.phone,
    registrationNumber: (applicant) => applicant.patientId,
  },
  manager: {
    name: (applicant) => applicant.name,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phone,
    organization: (applicant) => applicant.clinicId,
    registrationNumber: (applicant) => applicant.managerId,
    documents: [
      ["photo", "Photo"],
      ["aadhaarDocument", "Aadhaar"],
      ["panDocument", "PAN"],
      ["experienceCertificate", "Experience certificate"],
    ],
  },
  receptionist: {
    name: (applicant) => applicant.name,
    email: (applicant) => applicant.email,
    phone: (applicant) => applicant.phone,
    organization: (applicant) => applicant.clinicId,
    registrationNumber: (applicant) => applicant.receptionistId,
    documents: [
      ["photo", "Photo"],
      ["aadhaarDocument", "Aadhaar"],
      ["panDocument", "PAN"],
      ["experienceCertificate", "Experience certificate"],
    ],
  },
};

const getValue = (applicant, path) =>
  path.split(".").reduce((value, part) => value?.[part], applicant);

const toText = (value) => {
  if (value === undefined || value === null) return "";
  if (typeof value === "string") return value.trim();
  return String(value);
};

function buildVerificationApplication(providerType, applicant) {
  const normalizedType = String(providerType || "").toLowerCase();
  const config = applicantTypes[normalizedType];
  if (!PROVIDER_TYPES.includes(normalizedType) || !config) {
    throw new Error(`Unsupported verification provider type: ${providerType}`);
  }
  if (!applicant?._id) {
    throw new Error("A saved applicant profile is required for verification.");
  }

  const applicantName =
    toText(config.name(applicant)) ||
    toText(config.registrationNumber?.(applicant)) ||
    String(applicant._id);

  const documents = (config.documents || [])
    .map(([path, type]) => ({
      type,
      url: toText(getValue(applicant, path)),
      originalName: type,
    }))
    .filter((document) => document.url);

  return {
    providerType: normalizedType,
    applicantId: String(applicant._id),
    applicantName,
    email: toText(config.email?.(applicant)).toLowerCase(),
    phone: toText(config.phone?.(applicant)),
    organization: toText(config.organization?.(applicant)),
    specialty: toText(config.specialty?.(applicant)),
    registrationNumber: toText(config.registrationNumber?.(applicant)),
    documents,
    status: VERIFICATION_STATUS.PENDING,
    submittedAt: new Date(),
  };
}

module.exports = { buildVerificationApplication };
