#!/bin/bash


PMEM=0
MAX_CONCURRENT=1000
TMP_SYSCTL="/etc/sysctl.d/vxsure.conf"
DEF_SYSCTL="/tmp/sysctl_default.conf"
# Keep socket listen/SYN/netdev queues at 8192 for high-concurrency bursts,
# while keeping SoftIRQ netdev_budget moderate so NAPI polls yield promptly to workers.
BACKLOG=$(( 8192 ))
NETDEV_BUDGET=$(( 1200 ))

_IFS="${IFS}"
IFS=$'\t'
s=0
SPACE="$[ s += 20 ],$[ s += 20 ],$[ s += 20 ],$[ s += 20 ],$[ s += 20 ]"
declare -A _SYSCTLV
declare -A TCP_MEM
declare -A TCP_RMEM
declare -A TCP_WMEM
declare -a VV


__err_report() {
    echo "Error on line $1"
}

# lsmod | grep conntrack 2>&1 > /dev/null || modprobe ip_conntrack

# trap 'err_report $LINENO' ERR
#trap 'err_report ${BASH_SOURCE}:${FUNCNAME}:${LINENO}' ERR

trap 'echo "error: ${FUNCNAME}:${LINENO}"' ERR

VV+=("net.core.somaxconn")
VV+=("net.core.netdev_max_backlog")
VV+=("net.core.netdev_budget")
VV+=("net.core.busy_poll")
VV+=("net.core.rmem_default")
VV+=("net.core.rmem_max")
VV+=("net.core.wmem_default")
VV+=("net.core.wmem_max")
VV+=("net.ipv4.tcp_mem")
VV+=("net.ipv4.tcp_rmem")
VV+=("net.ipv4.tcp_wmem")
VV+=("net.ipv4.udp_mem")
VV+=("net.ipv4.udp_rmem_min")
VV+=("net.ipv4.udp_wmem_min")
VV+=("net.ipv4.tcp_window_scaling")
VV+=("net.ipv4.tcp_adv_win_scale")
VV+=("net.ipv4.tcp_fin_timeout")
VV+=("net.ipv4.ip_local_port_range")
VV+=("net.ipv4.tcp_abort_on_overflow")
VV+=("net.ipv4.tcp_tw_recycle")
VV+=("net.ipv4.tcp_tw_reuse")
VV+=("net.ipv4.tcp_max_tw_buckets")
VV+=("net.ipv4.tcp_keepalive_intvl")
VV+=("net.ipv4.tcp_keepalive_probes")
VV+=("net.ipv4.tcp_keepalive_time")
VV+=("net.ipv4.tcp_orphan_retries")
VV+=("net.ipv4.tcp_retries1")
VV+=("net.ipv4.tcp_retries2")
VV+=("net.ipv4.tcp_mtu_probing")
VV+=("net.ipv4.tcp_rfc1337")
VV+=("net.ipv4.tcp_max_syn_backlog")
VV+=("net.ipv4.netfilter.ip_conntrack_generic_timeout")
VV+=("net.ipv4.netfilter.ip_conntrack_tcp_timeout_established")
VV+=("net.netfilter.nf_conntrack_max")
VV+=("net.ipv4.tcp_no_metrics_save")
VV+=("net.ipv4.tcp_low_latency")
VV+=("net.ipv4.tcp_fastopen")
VV+=("vm.swappiness")
VV+=("vm.overcommit_memory")
VV+=("vm.overcommit_ratio")
VV+=("net.netfilter.nf_conntrack_udp_timeout")
VV+=("net.netfilter.nf_conntrack_udp_timeout_stream")
VV+=("net.netfilter.nf_flowtable_udp_timeout")
VV+=("kernel.numa_balancing")
VV+=("vm.zone_reclaim_mode")




for K in ${VV[*]};
do
	sysctl --names $K 2> /dev/null 1> /dev/null || continue;
	_SYSCTLV[$K]=`sysctl --values $K`
done

PRINT_DEFAULTS()
{
	[ -f ${DEF_SYSCTL} ] && return;

	for K in "${!_SYSCTLV[@]}"
	do 
		sysctl --names $K 2> /dev/null 1> /dev/null || continue;
		echo $K=${_SYSCTLV[$K]}; 
	done | sort | tee -a ${DEF_SYSCTL}
}

PHYSICAL_MEMORY()
{
# get physical memory available in the system
	PAGESIZE=$(getconf PAGESIZE)
	M_PAGES=$(getconf _PHYS_PAGES)
	PMEM=$(( M_PAGES * PAGESIZE ))
	CPUS=$(getconf _NPROCESSORS_ONLN)	

	#unless defined by caller, SOCKET Buffers shall not exceed 64 memory pages
	RECEIVE_SOCKET_BUFFERS=${RECEIVE_SOCKET_BUFFERS:- $(( PAGESIZE * 64 )) }
	SEND_SOCKET_BUFFERS=${SEND_SOCKET_BUFFERS:- $(( PAGESIZE * 64 )) }
}

OPTIMIZE_SOCKET_BUFFERS()
{
	_MAX_CONCURRENT=10000
	_SOCK_MEM=66
	[ "x${SOCK_MEM}" != "x" ] && [ ${SOCK_MEM} -gt 1 ] && _SOCK_MEM=$(( SOCK_MEM ))
	[ "x${MAX_CONCURRENT}" != "x" ] && [ ${MAX_CONCURRENT} -gt 1 ] && _MAX_CONCURRENT=$(( MAX_CONCURRENT ))
	
	[ "x${MAX_CONCURRENT}" == "x" ] && let MAX_CONCURRENT=${_MAX_CONCURRENT}
	
	
	# adjust somaxconn
	# vxsure sets listen queue ~= somaxconn 
	_SYSCTLV[net.core.somaxconn]=$(( BACKLOG ))
	_SYSCTLV[net.core.netdev_max_backlog]=$(( BACKLOG ))
	_SYSCTLV[net.ipv4.tcp_max_syn_backlog]=$(( BACKLOG ));
	# Raise TIME_WAIT bucket limit to prevent premature RSTs under high outbound connection churn.
	_SYSCTLV[net.ipv4.tcp_max_tw_buckets]=262144
	# Moderate SoftIRQ budget and weight so NIC polling does not starve VxSure worker threads.
	_SYSCTLV[net.core.netdev_budget]=$(( NETDEV_BUDGET ))
	# Disable busy_poll (0) on VirtIO/general NICs; spinning in kernel mode wastes System CPU time.
	_SYSCTLV[net.core.busy_poll]=0
	_SYSCTLV[net.core.dev_weight]=128
	# these values are not in bytes but in pages of memory
	# Limit maximum memory utilization for TCP to _SOCK_MEM% of physical RAM (/ 100).
	TCP_MEM[max]=$(( (_SOCK_MEM * M_PAGES) / 100 ))
	
	# Set the pressure level to 66% of maximum allocated TCP memory
	TCP_MEM[pressure]=$(( (66 * TCP_MEM[max]) / 100 )) # on a 2GB system this will be 330M

	# Set the low water-mark to 50% of TCP memory at pressure level	
	TCP_MEM[min]=$(( TCP_MEM[pressure] / 2 )) # on a 2GB system this will be 150M

	# concatenate the values (pages) for TCP_MEM
	_SYSCTLV[net.ipv4.tcp_mem]="${TCP_MEM[min]} ${TCP_MEM[pressure]} ${TCP_MEM[max]}"
	_SYSCTLV[net.ipv4.udp_mem]="${TCP_MEM[min]} ${TCP_MEM[pressure]} ${TCP_MEM[max]}"


	# setup the socket buffer memory allocation
	# set the min socket buffer size	

	TCP_RMEM[min]=$(( 64 * PAGESIZE ))
	TCP_WMEM[min]=$(( 64 * PAGESIZE ))

	_SYSCTLV[net.ipv4.udp_rmem_min]=$(( 64 * PAGESIZE ))
	_SYSCTLV[net.ipv4.udp_wmem_min]=$(( 64 * PAGESIZE ))
	
	# Default Socket buffer size
	# Handle 8 times of expected max concurrent connections

	# calculate max values for rmem and wmem in bytes, capped at 16 MB and floored at 64 pages
	# so per-socket auto-tuning has headroom without risking runaway kernel memory per flow.
	let BUF=$(( ( TCP_MEM[max] /  ( _MAX_CONCURRENT * 8 ) ) * PAGESIZE ))
	[ $BUF -gt 16777216 ] && BUF=16777216
	[ $BUF -lt $(( 64 * PAGESIZE )) ] && BUF=$(( 64 * PAGESIZE ))
	TCP_RMEM[max]=$(( BUF ))
	TCP_WMEM[max]=$(( BUF ))

	_SYSCTLV[net.core.rmem_max]=${TCP_RMEM[max]}
	_SYSCTLV[net.core.wmem_max]=${TCP_WMEM[max]}
	
	# DEFAULT_BUFFER should not exceed 256 pages of memory (1 MB) and at least 64 pages;
	# tcp_moderate_rcvbuf=1 will dynamically scale up individual flows that need more.
	MAX_DEFAULT_BUFFER=$(( 256 * PAGESIZE ))
	MIN_DEFAULT_BUFFER=$(( 64 * PAGESIZE ))
	DEFAULT_BUFFER=$(( (( TCP_MEM[min] / ( _MAX_CONCURRENT * 8 ) ) * PAGESIZE ) ))
	[ $DEFAULT_BUFFER -gt $MAX_DEFAULT_BUFFER ] && DEFAULT_BUFFER=$MAX_DEFAULT_BUFFER
	[ $DEFAULT_BUFFER -lt $MIN_DEFAULT_BUFFER ] && DEFAULT_BUFFER=$MIN_DEFAULT_BUFFER
	
	RCV_BUFFER=$(( DEFAULT_BUFFER ))
	SND_BUFFER=$(( DEFAULT_BUFFER ))
	
	_SYSCTLV[net.core.rmem_default]=$(( RCV_BUFFER ))
	_SYSCTLV[net.core.wmem_default]=$(( SND_BUFFER ))

	TCP_RMEM[default]=$(( RCV_BUFFER ))
	TCP_WMEM[default]=$(( SND_BUFFER ))
		
	_SYSCTLV[net.ipv4.tcp_rmem]="${TCP_RMEM[min]} ${TCP_RMEM[default]} ${TCP_RMEM[max]}"
	_SYSCTLV[net.ipv4.tcp_wmem]="${TCP_WMEM[min]} ${TCP_WMEM[default]} ${TCP_WMEM[max]}"

	
	# constants #
	# enable receive buffer auto-tuning, 
	# attempting to automatically size the buffer to match the size required by the path for full throughput.
	_SYSCTLV[net.ipv4.tcp_moderate_rcvbuf]=1
	_SYSCTLV[net.ipv4.tcp_window_scaling]=1
	# Reserve 50% of sk_rcvbuf for kernel sk_buff overhead (1) to avoid small-packet drops.
	_SYSCTLV[net.ipv4.tcp_adv_win_scale]=1 # Possible values are [-31, 31], inclusive.

	_SYSCTLV[net.ipv4.ip_local_port_range]="1999 65500"
	_SYSCTLV[net.ipv4.tcp_fin_timeout]=15
	_SYSCTLV[net.ipv4.ip_forward]=1
	_SYSCTLV[net.ipv4.conf.all.route_localnet]=1

	_SYSCTLV[net.ipv4.tcp_keepalive_time]=900
	_SYSCTLV[net.ipv4.tcp_keepalive_intvl]=75
	_SYSCTLV[net.ipv4.tcp_keepalive_probes]=9

	_SYSCTLV[net.ipv4.tcp_abort_on_overflow]=0; #1
	_SYSCTLV[net.ipv4.tcp_tw_recycle]=0; #0
	_SYSCTLV[net.ipv4.tcp_tw_reuse]=1; # 1 # 1was bad
	_SYSCTLV[net.ipv4.tcp_orphan_retries]=8
	_SYSCTLV[net.ipv4.tcp_retries1]=3
	_SYSCTLV[net.ipv4.tcp_retries2]=20

	# Probe MTU only when a black-hole is detected (1), avoiding unnecessary probes on every flow.
	_SYSCTLV[net.ipv4.tcp_mtu_probing]=1
	_SYSCTLV[net.ipv4.tcp_rfc1337]=1

	_SYSCTLV[net.ipv4.tcp_slow_start_after_idle]=0
	_SYSCTLV[net.ipv4.tcp_sack]=1
	_SYSCTLV[net.ipv4.tcp_ecn]=1
	_SYSCTLV[net.ipv4.tcp_no_metrics_save]=0
	_SYSCTLV[net.ipv4.tcp_low_latency]=0
	_SYSCTLV[net.ipv4.tcp_fastopen]=3
	# Enable tcp_timestamps (1): required by Linux for tcp_tw_reuse=1 and PAWS protection.
	_SYSCTLV[net.ipv4.tcp_timestamps]=1
	
	_SYSCTLV[net.netfilter.nf_conntrack_generic_timeout]=120
	_SYSCTLV[net.netfilter.nf_conntrack_tcp_timeout_established]=$(( 2 * 24 * 60 * 60 )) # 2 days

	# setup netfilter (with full net.netfilter. namespace prefix so sysctl --names recognizes them)
	_SYSCTLV[net.netfilter.nf_conntrack_tcp_timeout_close_wait]=10
	_SYSCTLV[net.netfilter.nf_conntrack_tcp_timeout_fin_wait]=15
	_SYSCTLV[net.netfilter.nf_conntrack_tcp_timeout_time_wait]=15 # 60
	_SYSCTLV[net.netfilter.nf_conntrack_tcp_timeout_unacknowledged]=15
	_SYSCTLV[net.netfilter.nf_conntrack_max]=$((2 * 1000 * 1000))
	_SYSCTLV[net.netfilter.nf_conntrack_buckets]=$(( 2 ** 18 ))
	
	_SYSCTLV[net.ipv4.neigh.default.gc_interval]=3600
	 
	# Set ARP cache entry timeout
	_SYSCTLV[net.ipv4.neigh.default.gc_stale_time]=3600
	 
	# Setup DNS threshold for arp 
	_SYSCTLV[net.ipv4.neigh.default.gc_thresh3]=40960
	_SYSCTLV[net.ipv4.neigh.default.gc_thresh2]=20480
	_SYSCTLV[net.ipv4.neigh.default.gc_thresh1]=10240

	_SYSCTLV[net.ipv4.conf.all.arp_ignore]=1
	_SYSCTLV[net.ipv4.conf.all.arp_announce]=2
	_SYSCTLV[net.ipv4.conf.all.arp_accept]=1
	
	_SYSCTLV[net.ipv4.conf.default.arp_ignore]=1
	_SYSCTLV[net.ipv4.conf.default.arp_announce]=2
	_SYSCTLV[net.ipv4.conf.default.arp_accept]=1
	
	_SYSCTLV[net.ipv4.conf.lo.arp_ignore]=1
	_SYSCTLV[net.ipv4.conf.lo.arp_announce]=2

	_SYSCTLV[net.ipv4.conf.all.rp_filter]=2
	_SYSCTLV[net.ipv4.conf.default.rp_filter]=2

	_SYSCTLV[vm.swappiness]=1
	# Use heuristic overcommit (0) so VxSure's multi-threaded virtual address reservations
	# do not trigger premature ENOMEM failures when physical RAM is still available.
	_SYSCTLV[vm.overcommit_memory]=0
	# _SYSCTLV[vm.overcommit_ratio]=60 # Only applies when vm.overcommit_memory=2

	# Disable automatic kernel NUMA page migration because VxSure explicitly
	# pins threads and IRQ affinities to NUMA/L3 cache domains; background page
	# scanning and migration would add TLB shootdown jitter and fight thread pinning.
	_SYSCTLV[kernel.numa_balancing]=0

	# Allow smooth cross-node memory allocation fallback when a local node fills up,
	# preventing sudden latency spikes caused by synchronous page reclaim stalls.
	_SYSCTLV[vm.zone_reclaim_mode]=0
	
#	for K in "${!_SYSCTLV[@]}"; do sysctl -w $K=${_SYSCTLV[$K]}; done 

return;
}



BUILD_SYSCTL()
{
	# Write to a temporary file and atomically replace TMP_SYSCTL so edits to
	# tcp_tune.sh always take effect on existing appliances instead of being skipped.
	local STAGE_SYSCTL="${TMP_SYSCTL}.tmp"

cat <<- _EOF > "${STAGE_SYSCTL}"

###############
#       TOTAL SYSTEM MEMORY=$(( M_PAGES * PAGESIZE )) bytes (${M_PAGES} pages)
#                      CPUS=${CPUS}
#                  SOCK_MEM=${_SOCK_MEM}
#            MAX_CONCURRENT=${_MAX_CONCURRENT}
# MAX TCP MEMORY ALLOCATION=$[ TCP_MEM[max] * PAGESIZE ]
#           DEFAULT RCV_BUF=${TCP_RMEM[default]}
#           DEFAULT SND_BUF=${TCP_WMEM[default]}
#               MAX RCV_BUF=${_SYSCTLV[net.core.rmem_max]}
#               MAX SND_BUF=${_SYSCTLV[net.core.wmem_max]}
###############
_EOF


	for K in "${!_SYSCTLV[@]}"
	do 
		sysctl --names $K 2> /dev/null 1> /dev/null || continue;
		echo $K=${_SYSCTLV[$K]}; 
#		sysctl -w $K=${_SYSCTLV[$K]}
	done | tee -a "${STAGE_SYSCTL}"

	echo "#######xx######" >> "${STAGE_SYSCTL}"
	mv -f "${STAGE_SYSCTL}" "${TMP_SYSCTL}"
}

LOAD_SYSCTL()
{

	[ "x${TMP_SYSCTL}" == "x" ] && return;
	[ ! -f ${TMP_SYSCTL} ] && return;
	
	sysctl --quiet --load=${TMP_SYSCTL}
}

LVS_HA_TUNING()
{
	
	_SYSCTLV[fs.file-max]=2097152

	for eth in $(ip link | awk -F: '$0 !~ "lo|vir|wl|^[^0-9]"{print $2}' | tr -d ' '); do
		_SYSCTLV[net.ipv4.conf.${eth}.arp_ignore]=1
		_SYSCTLV[net.ipv4.conf.${eth}.arp_announce]=2
		_SYSCTLV[net.ipv4.conf.${eth}.arp_accept]=1
		_SYSCTLV[net.ipv4.conf.${eth}.rp_filter]=2
	done
}

SET_UP_CONNTRACK()
{
	sysctl --names "net.netfilter.nf_conntrack_max" 2> /dev/null 1> /dev/null || return;
	
	NF_CONNTRACK_MAX=${_SYSCTLV[net.netfilter.nf_conntrack_max]}
	HASHSIZE=$(( NF_CONNTRACK_MAX / 8 ))
	[ ! -d /sys/module/nf_conntrack/parameters ] && mkdir -p /sys/module/nf_conntrack/parameters
	
	echo "${HASHSIZE}" > /sys/module/nf_conntrack/parameters/hashsize
	
}

ETH_TXQ()
{
	ip link | awk -F: '$0 !~ "lo|vir|wl|^[^0-9]"{print $2}' | tr -d ' ' | while read eth
	do
		ip link set $eth txqueuelen 10000
	done
}

MAIN()
{
	PRINT_DEFAULTS
	PHYSICAL_MEMORY
	OPTIMIZE_SOCKET_BUFFERS
	LVS_HA_TUNING
	BUILD_SYSCTL
	SET_UP_CONNTRACK
	LOAD_SYSCTL
	ETH_TXQ
	echo ""
	
}

MAIN
