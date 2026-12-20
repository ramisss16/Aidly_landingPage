# SuperAdmin backend development

- Organize features in `src/modules/<feature>/`. Add `<feature>.model.js`, `<feature>.controller.js`, `<feature>.service.js`, `<feature>.routes.js`, and `<feature>.validation.js` where applicable as each feature is implemented.
- Keep User and SuperAdmin authentication separate. Use SuperAdmin authentication for SuperAdmin routes.
- The backend lead owns shared infrastructure, authentication, employees, roles and permissions, and audit logs.
- The intern owns the verification module and its tests in `tests/verification/`.
- Access User-owned data through authorized User-service interfaces in `src/integrations/user-service/`. Direct access to User-owned database collections requires explicit authorization.
- Get the module owner's approval before modifying another developer's module.
- Never commit or push automatically.
