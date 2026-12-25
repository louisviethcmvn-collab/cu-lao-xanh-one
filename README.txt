CLX ONE guest site and Biên phòng management package

This package needs a Node server. The current static Render site cannot store
declarations or serve /bien-phong/.

Start:
  HOST=0.0.0.0 PORT=8090 ./start.sh

Guest site: /
Biên phòng: /bien-phong/
Commune declaration report: /manage/
Admin: /admin/

Biên phòng and the commune report use the management password.
Set CLX_MANAGE_PASSWORD before the first start, or read the password the
server writes on first start to server/data/manage-password.txt.
Admin uses a separate password: CLX_ADMIN_PASSWORD, or
server/data/admin-password.txt.

Declarations, photos, check-in times, and password files are stored in
server/data. That directory must stay on persistent storage. A host disk
that is wiped on restart will lose declarations.

The store in this package starts empty. It contains no guest records.
