# VxSure Secure Web Gateway (SWG)

VxSure is an enterprise-grade HTTP/HTTPS Secure Web Gateway (SWG) with SSL/TLS inspection, content filtering, threat intelligence, and policy enforcement. This guide covers installing, activating, verifying, and testing the **VxSure SWG Appliance** on **Debian 13 (Trixie) `amd64`**.

---

## 1. Architecture Overview

The `vxsure-appliance` meta-package provisions the complete proxy stack, local DNS/RBL resolution, service supervision, and system tuning:

```mermaid
flowchart LR
    Client["Client / Browser"] -->|HTTP/HTTPS :8080| Proxy["VxSure Core (vxsure)"]
    Proxy --> BIND["BIND9 (vxsure-bind9)"]
    Proxy --> RBL["RBLDNSD (vxsure-rbldnsd)"]
    Proxy --> AV["ClamAV (clamav-daemon)"]
    Monit["Monit (vxsure-monit)"] -.->|Supervises| Proxy
    Proxy --> Internet["Upstream Internet"]
```

**Bundled components in `vxsure-appliance`**:
- `vxsure` Ã¢â‚¬â€ Core SWG proxy engine and WebUI
- `vxsure-bind9` & `vxsure-rbldnsd` Ã¢â‚¬â€ Local DNS caching and DNSBL/RBL integration
- `vxsure-monit` Ã¢â‚¬â€ Service health supervision
- `vxsure-msktutil` Ã¢â‚¬â€ Kerberos/Active Directory keytab helper
- `clamav-daemon`, `keepalived`, `network-manager`, and operational utilities (`curl`, `jq`, `htop`, `ethtool`, `sqlite3`, etc.)
- System tuning: file descriptor limits (`/etc/security/limits.d/99-vxsure.conf`) and `en_US.UTF-8` locale.

---

## 2. Prerequisites & System Requirements

- **OS & Architecture**: **Debian 13 (Trixie)**, `amd64` (bare-metal, VM, Proxmox, or cloud instance) with `root` or `sudo` access.
- **Hardware**:
  - *Testing / Evaluation VM*: 2 vCPU, 4 GB RAM, 20 GB disk.
  - *Production Appliance*: 4+ vCPU, 8+ GB RAM, dedicated storage for `/var/log/vxsure`, `/var/cache/vxsure`, and `/var/db/vxsure`.
- **Network & Firewall**:
  - **Inbound**: `8080/tcp` (default proxy & WebUI port).
  - **Outbound (`443/tcp`)**: `downloads.vxsure.com` (APT repository & static downloads), `key.vxsure.com` (self-service licensing portal), `updates.vxsure.net` (licensing heartbeat, telemetry, and dynamic threat/signature updates), and `dump.vxsure.net` (optional support diagnostics/backup).

---

## 3. Quick Start: Installing via APT

### Step 1 Ã¢â‚¬â€ Configure the VxSure APT Repository

Run the official bootstrap script ([`vxsure.apt.sh`](https://downloads.vxsure.com/vxsure.apt.sh)):

```bash
curl -fsSL https://downloads.vxsure.com/vxsure.apt.sh | sudo bash
```

This script:
1. Installs `ca-certificates` and `curl` if missing, and checks for `amd64`.
2. Downloads and validates the VxSure GPG key into `/usr/share/keyrings/vxsure.asc`.
3. Configures the DEB822 source at `/etc/apt/sources.list.d/vxsure.sources` (`Suites: standard concept testing`).
4. Applies VxSure-scoped APT pinning in `/etc/apt/preferences.d/vxsure` (`Origin=VxSure` only, leaving Debian OS packages unaffected).
5. Runs `apt-get update`.

<details>
<summary>Manual APT Setup (without piping curl to bash)</summary>

```bash
sudo install -d -m 0755 /usr/share/keyrings
curl -fsSL https://downloads.vxsure.com/repo/vxsure.asc | sudo tee /usr/share/keyrings/vxsure.asc >/dev/null

sudo tee /etc/apt/sources.list.d/vxsure.sources >/dev/null <<'EOF'
Types: deb
URIs: https://downloads.vxsure.com/repo
Suites: standard concept testing
Components: main
Architectures: amd64
Signed-By: /usr/share/keyrings/vxsure.asc
EOF

sudo tee /etc/apt/preferences.d/vxsure >/dev/null <<'EOF'
Package: *
Pin: release o=VxSure,a=standard
Pin-Priority: 500

Package: *
Pin: release o=VxSure,a=concept
Pin-Priority: 200

Package: *
Pin: release o=VxSure,a=testing
Pin-Priority: 100
EOF

sudo apt-get update
```

</details>

### Step 2 Ã¢â‚¬â€ Choose a Release Channel & Install

| Channel | Suite (`Codename`) | APT Pin | Recommended For | Install Command |
| :--- | :--- | :---: | :--- | :--- |
| **Standard** *(default)* | `standard` (`stable`) | `500` | Production deployments | `sudo apt install -y vxsure-appliance` |
| **Concept** | `concept` (`beta`) | `200` | Customer production fixes / pre-release | `sudo apt install -y -t concept vxsure-appliance` |
| **Testing** | `testing` (`experimental`) | `100` | QA & testers validating latest builds | `sudo apt install -y -t testing vxsure-appliance` |

> [!TIP]
> To install only the core proxy engine without the full appliance stack, replace `vxsure-appliance` with `vxsure`.

---

## 4. Automated Proxmox / Cloud-Init Deployment

For automated provisioning of Debian 13 VMs or **LVS-DR cluster nodes** on Proxmox VE (including dynamic min/max LVM partitioning, SSH key-only hardening, and LVS-DR kernel tuning), see the dedicated guide:

Use a Debian 13 (Trixie) `amd64` cloud-init template and run `curl -fsSL https://downloads.vxsure.com/vxsure.apt.sh | sudo bash && sudo apt install -y vxsure-appliance` during first-boot provisioning.

---

## 5. Post-Installation Setup & Activation

1. **Verify the service is running**:
   ```bash
   systemctl status vxsure
   ```
2. **Configure your client/browser proxy** to `<APPLIANCE_IP>:8080` for both HTTP and HTTPS.
3. **Open the VxSure WebUI** through the proxy at:
   ```text
   http://vxsure.cfg/
   ```
   Or access it directly without proxy configuration at `http://<APPLIANCE_IP>:8080/vxsure.cfg/`.
4. **Activate the Appliance**:
   - Obtain or manage your activation key via the [VxSure Self-Service Portal](https://key.vxsure.com/).
   - Upload/apply the activation key in the VxSure WebUI.
5. **Enable HTTPS Inspection (Optional / Recommended)**:
   - Download the VxSure Root CA certificate from the WebUI (or `/usr/local/vxsure/security/ssl/ROOT_X509File.cer`) and import it into your client/browser Trusted Root Certification Authorities store.

---

## 6. Verification & Smoke Tests (Users & Testers)

Run these checks on the appliance to confirm healthy operation:

```bash
# 1. Service status & native startup log (should show 0 errors and valid activation)
systemctl status vxsure
tail -n 50 /var/log/vxsure/native/vxsure.log

# 2. HTTP proxy & WebUI reachability (expects HTTP/1.1 200 OK)
curl -s -I -x http://127.0.0.1:8080 http://vxsure.cfg/index.html

# 3. HTTPS proxy & TLS handshake check
curl -s -I -k -x http://127.0.0.1:8080 https://www.google.com/

# 4. Verify installed version & active APT channel
apt-cache policy vxsure vxsure-appliance
```

---

## 7. Upgrading, Service Management & Key Paths

- **Upgrade within your channel**:
  ```bash
  sudo apt-get update && sudo apt-get install -y -t <standard|concept|testing> vxsure-appliance
  ```
- **Service control**:
  ```bash
  sudo systemctl start|stop|restart|reload vxsure
  sudo monit summary
  ```
- **Key Paths**:
  | Component | Path |
  | :--- | :--- |
  | Startup parameters | `/opt/vxsure/startup.ini` |
  | Active policy config | `/usr/local/vxsure/security/policies/config.xml` |
  | SSL certificates & Root CA | `/usr/local/vxsure/security/ssl/` |
  | Native / startup log | `/var/log/vxsure/native/vxsure.log` |
  | Extended access log | `/var/log/vxsure/extended/extended.log` |

---

## 8. Troubleshooting & Reporting Issues

If you encounter a problem while testing VxSure:

1. Collect diagnostics:
   ```bash
   journalctl -xeu vxsure.service | tail -n 50
   tail -n 100 /var/log/vxsure/native/vxsure.log
   apt-cache policy vxsure vxsure-appliance
   ```
2. Open an issue at **[VXSure/proxy_instance/issues](https://github.com/VXSure/proxy_instance/issues)** and include:
   - Debian version (`cat /etc/os-release`) and APT channel (`standard`, `concept`, or `testing`)
   - Output of `apt-cache policy vxsure`
   - Clear reproduction steps and relevant excerpts from `vxsure.log`

