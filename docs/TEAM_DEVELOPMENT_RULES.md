# Development preview ownership

Developer 01 owns production routing, ProtectedRoute, the preview root/layout and directory. The only authorised production router change here is the DEV-gated lazy /dev/* registration. Production /finance, /chores and /household stay protected.

Developers 02, 03 (nicole1203), 04 own FinancePreview.tsx, ChoresPreview.tsx, HouseholdPreview.tsx respectively under src/dev/previews/. Update only your own entry and the corresponding status row in src/dev/previewFeatures.ts. Reuse existing isolated demo pages/providers; do not invent feature implementations or fake Auth sessions. No Supabase requests or real data in previews. No static src/dev imports from production modules. Run the checks in DEV_PREVIEWS.md before requesting integration.

Database schemas, Auth providers and active-household context are outside this preview release. No database deployment or feature-schema approval is implied. Do not commit/push/merge or switch branches automatically.

## Shared database ownership

Developer 01 owns schema, typed Supabase client, Auth/household context contracts and remote migrations. Reserve 00001–00009 core, 00010–00019 Finance, 00020–00029 Chores, 00030–00039 Household, 00040+ integration; dependencies still determine deployment order. Never rewrite deployed sources, replay the initial bundle, or modify history without approval. All feature proposals require central review, RLS and cross-household relational integrity. Feature schemas are not approved by this database release. Preview entry ownership/rules above remain unchanged.
