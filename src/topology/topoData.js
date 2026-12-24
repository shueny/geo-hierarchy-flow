// Demo inventory and probe results. In a real app both come from the backend and are read-only here;
// what the user edits is the topology document in topoMath.js.
export const TYPE_ORDER = ["firewall", "router", "switch", "server", "other"];

const device = (id, type, ip, status = "up") => ({ id, name: id, type, ip, status });
export const DEVICES = [
  device("FW-01", "firewall", "10.0.1.1"),
  device("RT-01", "router", "10.0.0.1"),
  device("SW-CORE-1", "switch", "10.0.10.11"),
  device("SW-CORE-2", "switch", "10.0.10.12"),
  device("SW-ACC-1", "switch", "10.0.10.31"),
  device("WEB-01", "server", "10.0.20.11", "down"),
  device("WEB-02", "server", "10.0.20.12"),
  device("API-01", "server", "10.0.20.21"),
  device("DB-01", "server", "10.0.30.11", "down"),
  device("DB-02", "server", "10.0.30.12"),
  device("VM-HOST-1", "server", "10.0.30.50"),
  device("BACKUP-01", "server", "10.0.30.60"),
  device("KVM-01", "other", "10.0.40.42"),
  device("PDU-01", "other", "10.0.40.40"),
];

const link = (id, a, portA, b, portB, found) => ({ id, a, portA, b, portB, found });
// `found`: the probe now sees other ports than the ones on record. The user decides which is right.
export const PROBED_LINKS = [
  link("l1", "FW-01", "Gi0/1", "RT-01", "Gi0/0"),
  link("l2", "RT-01", "Te1/1", "SW-CORE-1", "Te1/0/1"),
  link("l3", "RT-01", "Te1/2", "SW-CORE-2", "Te1/0/1"),
  link("l4", "SW-CORE-1", "Te1/0/4", "SW-CORE-2", "Te1/0/4"),
  link("l5", "SW-CORE-1", "Gi1/0/12", "SW-ACC-1", "Gi0/48"),
  link("l6", "SW-CORE-1", "Gi1/0/19", "WEB-01", "eth0"),
  link("l7", "SW-CORE-2", "Gi1/0/2", "WEB-02", "eth0"),
  link("l8", "SW-CORE-2", "Gi1/0/3", "API-01", "eth0"),
  link("l9", "SW-ACC-1", "Gi0/7", "DB-01", "eth0"),
  link("l10", "SW-ACC-1", "Gi0/8", "DB-02", "eth0", { portA: "Gi0/20", portB: "eth0" }),
  link("l11", "SW-ACC-1", "Gi0/21", "BACKUP-01", "eth0"),
];
export const SUBNETS = ["10.0.0.0/24", "10.0.10.0/24", "10.0.20.0/24", "10.0.30.0/24", "10.0.40.0/24"];
export const START_ON_MAP = DEVICES.map((d) => d.id).filter((id) => !["BACKUP-01", "KVM-01", "PDU-01"].includes(id));
