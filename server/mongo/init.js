// Executed by mongosh only on first initialization of the Docker volume.
const clinical = db.getSiblingDB("clinicflow");
clinical.createUser({
  user: "cf_app",
  pwd: require("fs").readFileSync("/run/secrets/app_password", "utf8").trim(),
  roles: [{ role: "readWrite", db: "clinicflow" }],
});
