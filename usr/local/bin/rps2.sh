#!/bin/bash

PLANFILE="/etc/appliance/nicplan.txt"

declare -A NIC

	
RPS_CPUS=();
XPS_CPUS=();
XPS_RQS=();
declare -A SHARE;


:<< _EOF
What:		/sys/class/net/<iface>/queues/tx-<queue>/xps_cpus
Date:		November 2010
KernelVersion:	2.6.38
Contact:	netdev@vger.kernel.org
Description:
		** Mask of the CPU(s) ** currently enabled to participate into the
		Transmit Packet Steering packet processing flow for this
		network device transmit queue. Possible values depend on the
		number of available CPU(s) in the system.

What:		/sys/class/net/<iface>/queues/tx-<queue>/xps_rxqs
Date:		June 2018
KernelVersion:	4.18.0
Contact:	netdev@vger.kernel.org
Description:
		** Mask of the receive queue(s) ** currently enabled to participate
		into the Transmit Packet Steering packet processing flow for this
		network device transmit queue. Possible values depend on the
		number of available receive queue(s) in the network device.
		Default is disabled.
_EOF

let CPUS=$(nproc)
let CC=$(( CPUS - 1 ))
ALL_CPUS=( `seq 0 $CC` )

CPU_BITMAP=`echo  "obase=16; ibase=10; $(( ( 1 << CPUS ) - 1 ))" | bc`	
let NETDEV_BUDGET=`sysctl -n net.core.netdev_budget`;

systemctl stop irqbalance.service

GENERATE_NICPLAN()
{
	[ -f "$PLANFILE" ] && return
	
	mkdir -p $(dirname "$PLANFILE")
	
	echo "# Plan for NIC" > "$PLANFILE"
	echo "" >> "$PLANFILE"
	
	local NICS=(`ip link | awk -F: '$0 !~ "lo|virbr|wl|^[^0-9]"{print $2}' | tr -d ' '`)
	
	local ROLE="IN"
	for IFACE in "${NICS[@]}"; do
		echo "NIC[$IFACE]=$ROLE" >> "$PLANFILE"
		[ "$ROLE" == "IN" ] && ROLE="OUT" || ROLE="IN"
	done
	echo "" >> "$PLANFILE"
	
	ROLE="IN"
	for IFACE in "${NICS[@]}"; do
		local VIRTIO_DEV=$(basename $(readlink /sys/class/net/$IFACE/device 2>/dev/null) 2>/dev/null)
		if [[ "$VIRTIO_DEV" == virtio* ]]; then
			echo "# Interrupt queues for interface $IFACE ($VIRTIO_DEV)" >> "$PLANFILE"
			echo "NIC[$VIRTIO_DEV-input]=$ROLE" >> "$PLANFILE"
			echo "NIC[$VIRTIO_DEV-output]=$ROLE" >> "$PLANFILE"
			echo "" >> "$PLANFILE"
		fi
		[ "$ROLE" == "IN" ] && ROLE="OUT" || ROLE="IN"
	done
}

GENERATE_NICPLAN

[ -f /etc/appliance/nicplan.txt ] && . /etc/appliance/nicplan.txt


ORD_CORE_MASK()
{
	local s=$3;
	local l=$4;
	local z=0	
	local i=0;
	declare -a tc;
	local x=0;

	declare -n I="$1" OP="$2"
	tc=( ${I[@]:s:l}  )	
	tc+=( ${I[@]} )
	tc=( ${tc[@]:0:l}  )
	
	[[ ${#tc[@]} -eq 0 ]] && OP=0 && return;
	
	for (( i=0; i < ${#tc[*]}; i++ ))
	do
		let b=$x
		z=$(( 1 << tc[i] ))
		x=$(( b | z ))
	done
	
	OP=$x;
}

BITS_COMBINE()
{
	local i=0;
	local r=0;
	local x=0;
	declare -n A="$1" B="$2"
	
	for (( i=0; i < ${#A[@]} ; i++ ))
	do
		x=$(( A[i] ))
		r=$(( x | r ))
	done
	B=$(( r ))	
}

GET_CORE_MASK()
{
	local z=0
	local s=0;
	local i=0;
	local BITS=();
	local m=0;
	local x=$3
	local USE=();
	local t=0;
	local p=0;

	declare -n I="$1" O="$2"
	
	[ ${#I[@]} -le 0 ] && O=( 0 ) && return;
	
	let m=${#I[@]}
	let s=$(( m * x ))

	let i=0;

	for (( i=0 ; i < s; i++ ))
	do
		t=$(( i % m ))
		p=$(( I[t] ))
		z=$(( 1 << p ))
		BITS+=( $z )
	done


	for (( t=0, i=0 ; i < m ; i++, t++ ))
	do		
		USE=( ${BITS[@]:t:x} )
		BITS_COMBINE USE O[$i] 
	done
	
}

ETHTOOL_SET_RING()
{
	echo "$FUNCNAME $*"
	local IFACE=$1
	local Q=$(( 0 ))
	local J=();
	declare -A V=()
	
	# Max Ring parameters for ${IFACE}:
	
	ethtool "${IFACE}" 2> /dev/null || return;
	
	J=(`ethtool -g ${IFACE} | head -n 6 | grep -i "RX:"`); [ ${#J[@]} -gt 0 ] && V[RX]=${J[-1]}
	J=(`ethtool -g ${IFACE} | head -n 6 | grep -i "RX Mini:"`);  [ ${#J[@]} -gt 0 ] && V[RXM]=${J[-1]}
	J=(`ethtool -g ${IFACE} | head -n 6 | grep -i "RX Jumbo:"`);  [ ${#J[@]} -gt 0 ] && V[RXJ]=${J[-1]}
	J=(`ethtool -g ${IFACE} | head -n 6 | grep -i "TX:"`);  [ ${#J[@]} -gt 0 ] && V[TX]=${J[-1]}
	
	[ ${#V[@]} -le 0 ] && return;
	
	ethtool -G ${IFACE} rx ${V[RX]} rx-mini ${V[RXM]} rx-jumbo ${V[RXJ]} tx ${V[TX]} # 2> /dev/null

	# Max Channel parameters for ${IFACE}:
	V=();

	J=(`ethtool -l ${IFACE} | head -n 6 | grep -i "RX:"`); [ ${#J[@]} -gt 0 ] && V[RX]=${J[-1]}
	J=(`ethtool -l ${IFACE} | head -n 6 | grep -i "TX:"`); [ ${#J[@]} -gt 0 ] && V[TX]=${J[-1]}
	J=(`ethtool -l ${IFACE} | head -n 6 | grep -i "Other:"`); [ ${#J[@]} -gt 0 ] && V[Other]=${J[-1]}
	J=(`ethtool -l ${IFACE} | head -n 6 | grep -i "Combined:"`); [ ${#J[@]} -gt 0 ] && V[Combined]=${J[-1]}

	[ ${#V[@]} -le 0 ] && return;

	ethtool --set-channels ${IFACE} rx ${V[RX]} tx ${V[TX]} other ${V[Other]} combined ${V[Combined]}  # 2> /dev/null
}

IRQ_SETUP()
{
	echo "$FUNCNAME $*"

	local IFACE=$1	
	local Q=0; # ${#IRQS[*]}
	local CPU_BITMASK=();
	local USE_CORES=();
	local CORE_LIST=();
	local M="IN"
	local i=0;
	local IRQS=();

	
	IRQS=(`grep -iE "$IFACE" /proc/interrupts | awk -F':' '{print $1}'`) 
	echo "$IFACE: IRQS[ ${IRQS[@]} ]"
	
	let Q=${#IRQS[*]}
	
	[ $Q -le 0 ] && return;
	
	M="${NIC[${IFACE}]}"
	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && CORE_LIST=( "${OUT_IRQ_CPUS[@]}" ) || CORE_LIST=( "${IN_IRQ_CPUS[@]}" )	

	s=$(( CORE_LIST[0] ))	
	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && let let M=$(( SHARE[CPU_OUT_IRQ] )) || let let M=$(( SHARE[CPU_IN_IRQ] ))
	
	[[ $s -lt 0 ]] && z=$(( ( 1 << `nproc` ) - 1 )) && USE_CORES=( $z )
	
	[[ $s -ge 0 ]] && GET_CORE_MASK CORE_LIST USE_CORES $M

	for (( i=0; ${#CPU_BITMASK[*]} < Q ; i++ ))
	do
		CPU_BITMASK+=( ${USE_CORES[*]}  )
	done

	echo "$FUNCNAME $IFACE: [${CORE_LIST[@]}]:  ${CPU_BITMASK[@]}"
	
	for (( i = 0 ; i < Q  ; i++ )) 
	do
		printf "%08x" "${CPU_BITMASK[$i]}" > /proc/irq/${IRQS[$i]}/smp_affinity
		local CC=`</proc/irq/${IRQS[$i]}/smp_affinity`
		printf "%s %-27s %s %016d\n" $IFACE /proc/irq/${IRQS[$i]}/smp_affinity $CC `echo  "obase=2; ibase=16; ${CC^^}" | bc` 
	done
	
	return 0;	
}

RPS_SETUP()
{
	echo "$FUNCNAME $*"

	local IFACE=$1
	
	local M="IN"
	local RPS_CPUS=()
	local CPU_BITMASK=();
	local USE_CORES=();
	local CORE_LIST=();
	local RPS_FLOW_CNT=0;
	local Q=0
	local i=0;
	local s=-1;
	
	[ ! -d /sys/class/net/$IFACE/queues/ ] && echo "$IFACE: No rps_cpus" && return;

	RPS_CPUS=( `find /sys/class/net/$IFACE/queues/ -name rps_cpus | sort -V` )
	let Q=${#RPS_CPUS[*]}
	
	[ $Q -le 0 ] && echo "$IFACE: No rps_cpus" && return;
	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && CORE_LIST=( "${OUT_RPS_CPUS[@]}" ) || CORE_LIST=( "${IN_RPS_CPUS[@]}" )	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && RPS_FLOW_CNT=$(( OUT_FLOW_COUNT )) || RPS_FLOW_CNT=$(( IN_FLOW_COUNT ))


	[ "x${NIC[${IFACE}]}" == "xOUT" ] && let let M=$(( SHARE[CPU_OUT_RPS] )) || let let M=$(( SHARE[CPU_IN_RPS] ))


	s=$(( CORE_LIST[0] ))
	[[ $s -lt 0 ]] && z=$(( ( 1 << `nproc` ) - 1 )) && USE_CORES=( $z )		
	[[ $s -ge 0 ]] && GET_CORE_MASK CORE_LIST USE_CORES $M
			
	for (( i=0; ${#CPU_BITMASK[*]} < Q ; i++ ))
	do
		CPU_BITMASK+=( ${USE_CORES[*]}  )
	done
		
	echo "$FUNCNAME $IFACE [${CORE_LIST[*]}]:  ${CPU_BITMASK[*]}"
		
	for (( i = 0 ; i < Q  ; i++ )) 
	do
		printf "%08X" ${CPU_BITMASK[$i]}  > ${RPS_CPUS[$i]}
		
		MAX_RPS_FLOW_CNT=$(( RPS_FLOW_CNT + MAX_RPS_FLOW_CNT ))
		local CC=`<${RPS_CPUS[$i]}`
		printf "%s %s\t %s\t %016s\n" $IFACE ${RPS_CPUS[$i]} $CC `echo  "obase=2; ibase=16; ${CC^^}" | bc` 

		D=`dirname ${RPS_CPUS[$i]}`
		echo $(( RPS_FLOW_CNT ))  > ${D}/rps_flow_cnt
		echo -e "$IFACE \t ${D}/rps_flow_cnt `<${D}/rps_flow_cnt`		"
	done
	return;
}

XPS_SETUP()
{
	echo "$FUNCNAME $*"

	local IFACE=$1
	
	local M="IN"
	local XPS_CPUS=()
	local CPU_BITMASK=();
	local USE_CORES=();
	local CORE_LIST=();
	local Q=0
	local i=0;

	[ ! -d /sys/class/net/$IFACE/queues/ ] && echo "$IFACE: No xps_cpus" && return;

	XPS_CPUS=( `find /sys/class/net/$IFACE/queues/ -name xps_cpus | sort -V` )
	let Q=${#XPS_CPUS[*]}
	[ $Q -le 0 ] && echo "$IFACE: No xps_cpus" && return;

	M="${NIC[${IFACE}]}"
	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && CORE_LIST=( "${OUT_XPS_CPUS[@]}" ) || CORE_LIST=( "${IN_XPS_CPUS[@]}" )
	
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && let let M=$(( SHARE[CPU_OUT_XPS] )) || let let M=$(( SHARE[CPU_IN_XPS] ))
	
	s=$(( CORE_LIST[0] ))
	[[ $s -lt 0 ]] && z=$(( ( 1 << `nproc` ) - 1 )) && USE_CORES=( $z )		
	[[ $s -ge 0 ]] && GET_CORE_MASK CORE_LIST USE_CORES $M
		
	for (( i=0; ${#CPU_BITMASK[*]} < Q ; i++ ))
	do
		CPU_BITMASK+=( ${USE_CORES[*]}  )
	done

	echo "$FUNCNAME $IFACE [${CORE_LIST[*]}]:  ${CPU_BITMASK[*]}"
	
	for (( i = 0 ; i < Q  ; i++ )) 
	do
		printf "%08X" ${CPU_BITMASK[$i]}  > ${XPS_CPUS[$i]}
		local CC=`<${XPS_CPUS[$i]}`
		printf "%s %s\t %s\t %016s\n" $IFACE ${XPS_CPUS[$i]} $CC `echo  "obase=2; ibase=16; ${CC^^}" | bc` 
	done
	return;
}


RXQS_SETUP()
{
	echo "$FUNCNAME $*"
	
	local IFACE="$1"
	local QUEUE_BITMASK=();
	local ALL_QUEUES=();
	local USE_QUEUES=();
	local X_QUEUES=();
	local i=0;
	local M="IN"
	local XPS_RQS=();
	local Q=0
	
	[ ! -d /sys/class/net/$IFACE/queues/ ] && echo "$IFACE: No xps_rxqs" && return;

	
	XPS_RQS=(`find /sys/class/net/$IFACE/queues/ -name "xps_rxqs" | sort -V`)
	let Q=${#XPS_RQS[@]}
		
	[ $Q -le 0 ] && return;

	M="${NIC[${IFACE}]}"

	[ "x${M}" == "xOUT" ] && ALL_QUEUES=( "${OUT_XPS_RQS[@]}" ) || ALL_QUEUES=( "${IN_XPS_RQS[@]}" )
	
	i=$(( Q - 1 ))
	
	s=$(( ALL_QUEUES[0] ))
	[ "x${NIC[${IFACE}]}" == "xOUT" ] && let let M=$(( SHARE[QUE_OUT_RXQ] )) || let let M=$(( SHARE[QUE_IN_RXQ] ))
	
	[[ $s -ge 0 ]] && GET_CORE_MASK ALL_QUEUES USE_QUEUES $M	
	[[ $s -lt 0 ]] && z=$(( ( 1 << Q ) - 1 )) && USE_QUEUES=( $z )
	
	
	X_QUEUES=( `seq 0 $i` )
		
	for (( i=0; ${#QUEUE_BITMASK[*]} < Q ; i++ ))
	do
		QUEUE_BITMASK+=( ${USE_QUEUES[*]}  )
	done

	echo -e "$FUNCNAME $IFACE \t QUEUE_BITMASK: [${#QUEUE_BITMASK[*]}]:  ${QUEUE_BITMASK[*]}"

	for (( i = 0 ; i < Q  ; i++ )) 
	do
		printf "%08X" ${QUEUE_BITMASK[$i]} >  ${XPS_RQS[$i]}		
		local CC=`<${XPS_RQS[$i]}`
		printf "%s %s\t %s\t %016s\n" $IFACE ${XPS_RQS[$i]} $CC `echo  "obase=2; ibase=16; ${CC^^}" | bc` 
		
	done
	
}


MAIN()
{		
	${PLAN}
	
	echo "NIC[${#NIC[@]}]: ${!NIC[@]}"
	local IFACE=	
	systemctl stop irqbalance.service
	let XMAX_RPS_FLOW_CNT=$(( MAX_RPS_FLOW_CNT ))
		
	for K in "${!NIC[@]}"
	do
		IFACE=$K
		[ "x${NIC[$K]}" != "xOUT" ] && NIC[$K]="IN"
		echo "Tuning $IFACE: ${NIC[$K]}"
		
		ETHTOOL_SET_RING "${IFACE}"
		[ "x${NOTUNE}" != "xY" ] && IRQ_SETUP "${IFACE}"
		RPS_SETUP "${IFACE}" 
		XPS_SETUP "${IFACE}"
		RXQS_SETUP "${IFACE}"
	done
	
	# MAX_RPS_FLOW_CNT=0 # $(( 1 << 16 ))
	
	let FF=$(( MAX_RPS_FLOW_CNT ))

	[[ $XMAX_RPS_FLOW_CNT == 0 ]] && let FF=$(( 0 ))
		
	echo $FF > /proc/sys/net/core/rps_sock_flow_entries
}

DIRECT()
{
	IN_RPS_CPUS=( 0 );
	IN_XPS_CPUS=( 0 ); 
	IN_IRQ_CPUS=( x ); 
	IN_XPS_RQS=( 0 ); #( ${ALL_CPUS[@]:-1:0} ); 
	let IN_FLOW_COUNT=0

	let n=$(( R + I + C ))
	let W=$(( T - n ))

	OUT_RPS_CPUS=( 0 ); 
	OUT_XPS_CPUS=( 0 );
	OUT_IRQ_CPUS=( x );
	OUT_XPS_RQS=( 0 ); # ( ${ALL_CPUS[@]:-1:0} ); 
	let OUT_FLOW_COUNT=0
	
	NOTUNE=Y
}

PLANVIRTIO_S()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=();
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# Active PLANVIRTIO() — Current #1 Leader (PLANVIRTIO_03, Run H):
# R=1 (Core 0 reserved), I=0 (shared IN/OUT cores 1..15), SHARE_XPS=1/1,
# IN_XPS_RQS=ALL_CPUS (1:1 reply locality on vmx0), OUT_XPS_RQS=() (pure 1:1 xps_cpus for RFS on vmx1).
# Observed: 535.89 req/s, 1,780 ms RT, 0 errors, 5.81 ms/xact (0-10m), load1 max 10.53, RSS 1,048 MB.
PLANVIRTIO()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=();
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}



[ ! -d /usr/local/src/results ] && mkdir -p /usr/local/src/results/
PLAN=PLANVIRTIO
ln -fs /usr/local/src/results/${PLAN} /usr/local/src/results/test_plan
MAIN | tee -a /usr/local/src/results/${PLAN}
exit;

### Past Tests ###
# Ranked strictly from best-performing (top) to worst-performing (bottom)
# under 1000-user realistic_1000.pg (10m p-Test + full drain) with updated tcp_tune.sh.

# PLANVIRTIO_03 (Run H): R=1, I=0, SHARE_XPS=1/1, IN_XPS_RQS=ALL_CPUS (1:1), OUT_XPS_RQS=()
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 321,911 txns, 535.89 req/s, 1,780 ms mean RT, 0 errors
#   - HTML Report   : 536.13 req/s (9.84m), cnt-zero 787.5ms, cnt-large 59,388ms
#   - 0-10m Proxy   : 640,928 xacts, 8.93 GB out, 3,723.5s CPU (6.21 cores, 5.81 ms/xact)
#                     medDelta U/S/T = 8.28/3.88/12.23s, load1 med/max = 7.28/10.53
#   - Full Active   : 732s (2.2m drain to 0), 12.51 GB out, 3,904.4s CPU (5.33 cores),
#                     peak load1 = 10.53, peak RSS = 1,048 MB, RunProc mean/max = 7.07/46
#   - IRQ Balance   : virtio2=8,643,356 (CPU0=2, CPU1=1,092k, CPU2..15=528k-556k)
#                     virtio3=8,469,222 (CPU0=1, CPU1=598k, CPU2..15=547k-578k)
#   - Notes         : Beat PLANVIRTIO_01 on throughput (+1.26 req/s), RT (-12 ms),
#                     CPU efficiency (5.81 vs 5.85 ms/xact), RSS (-78 MB), and total bytes (12.51 GB).
#                     1:1 xps_rxqs on vmx0 (no RPS) pairs RX/TX queues for reply locality,
#                     while xps_rxqs=0 on vmx1 keeps RFS-steered outbound transmits lock-free.
PLANVIRTIO_03()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=( "${ALL_CPUS[@]}" );
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_01 (Run F): R=1, I=0, SHARE_XPS=1/1, IN_XPS_RQS=(), OUT_XPS_RQS=()
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 321,028 txns, 534.63 req/s, 1,792 ms mean RT, 0 errors
#   - HTML Report   : 535.28 req/s (9.67m), cnt-zero 790.6ms, cnt-large 61,914ms
#   - 0-10m Proxy   : 641,837 xacts, 9.03 GB out, 3,752.7s CPU (6.26 cores, 5.85 ms/xact)
#                     medDelta U/S/T = 8.31/3.93/12.33s, load1 med/max = 6.61/10.08
#   - Full Active   : 725s (2.1m drain to 0), 12.45 GB out, 3,913.5s CPU (5.40 cores),
#                     peak load1 = 10.08, peak RSS = 1,126 MB, RunProc mean/max = 7.53/33
#   - IRQ Balance   : virtio2=8,658,970 (CPU0=2, CPU1=711k, CPU2..15=550k-604k)
#                     virtio3=8,387,635 (CPU0=2, CPU1=601k, CPU2..15=539k-580k)
#   - Notes         : Core 0 reserved cleanly; zero end-of-test load spike; ~47 MB/s drain.
PLANVIRTIO_01()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=();
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_02 (Run G): R=0, I=0, SHARE_XPS=1/1, IN_XPS_RQS=(), OUT_XPS_RQS=()
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 320,148 txns, 533.03 req/s, 1,797 ms mean RT, 0 errors
#   - HTML Report   : 533.65 req/s (9.42m), cnt-zero 793.4ms, cnt-large 62,240ms
#   - 0-10m Proxy   : 637,190 xacts, 8.96 GB out, 3,759.5s CPU (6.27 cores, 5.90 ms/xact)
#                     medDelta U/S/T = 8.23/3.82/12.07s, load1 med/max = 7.74/38.91
#   - Full Active   : 730s (2.1m drain to 0), 12.39 GB out, 3,936.9s CPU (5.39 cores),
#                     peak load1 = 38.91, peak RSS = 1,168 MB, RunProc mean/max = 7.71/63
#   - IRQ Balance   : virtio2=8,682,627 (CPU0=572k, CPU1=557k, CPU2..15=526k-567k)
#                     virtio3=8,414,004 (CPU0=549k, CPU1=531k, CPU2..15=515k-539k)
#   - Notes         : Even with new tcp_tune.sh, putting 1.12M NIC IRQs on Core 0
#                     caused mid-test load1 spike (38.91 vs 10.08 in _01) and RP max 63 vs 33,
#                     with slightly lower throughput (-1.6 req/s) and higher RSS (+42 MB).
PLANVIRTIO_02()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=0
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=();
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_07 (Run L): R=1, I=0, SHARE_XPS=4/4, IN_XPS_RQS=ALL_CPUS (1:1), OUT_XPS_RQS=ALL_CPUS (1:1)
# (Original Run D PLANVIRTIO re-tested under updated tcp_tune.sh)
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 316,410 txns, 526.90 req/s, 1,817 ms mean RT, 0 errors
#   - HTML Report   : 526.85 req/s (10.00m), cnt-zero 798.4ms, cnt-large 60,889ms
#   - 0-10m Proxy   : 630,011 xacts, 8.84 GB out, 3,650.9s CPU (6.08 cores, 5.79 ms/xact)
#                     medDelta U/S/T = 8.21/3.75/11.97s, load1 med/max = 9.51/14.41
#   - Full Active   : 728s (2.2m drain to 0), 12.20 GB out, 3,821.6s CPU (5.25 cores),
#                     peak load1 = 14.41, peak RSS = 1,028 MB, RunProc mean/max = 7.01/29
#   - IRQ Balance   : virtio2=8,492,794 (CPU0=2, CPU1=1,069k, CPU2..15=506k-547k)
#                     virtio3=8,130,984 (CPU0=2, CPU1=901k, CPU2..15=462k-563k)
#   - Notes         : Updated tcp_tune.sh eliminated Run D's drain stall (48.79 -> 14.41 load1,
#                     8,467s -> 3,822s CPU), but rxqs=11 + XPS=4 still trailed PLANVIRTIO_03 by
#                     -9.0 req/s (-1.68%) with higher load1 (9.51 vs 7.28 med) and CPU1 OUT IRQ skew.
PLANVIRTIO_07()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=4;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=4;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=( "${ALL_CPUS[@]}" );
	OUT_XPS_RQS=( "${ALL_CPUS[@]}" );

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_05 (Run J): R=1, I=0, SHARE_XPS=1/1, IN_XPS_RQS=ALL_CPUS (1:1), OUT_XPS_RQS=ALL_CPUS (1:1)
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 316,193 txns, 526.43 req/s, 1,810 ms mean RT, 0 errors
#   - HTML Report   : 527.16 req/s (9.75m), cnt-zero 794.2ms, cnt-large 66,867ms
#   - 0-10m Proxy   : 628,376 xacts, 8.90 GB out, 3,680.6s CPU (6.14 cores, 5.86 ms/xact)
#                     medDelta U/S/T = 8.11/3.71/11.82s, load1 med/max = 7.42/12.71
#   - Full Active   : 731s (2.2m drain to 0), 12.36 GB out, 3,861.2s CPU (5.28 cores),
#                     peak load1 = 12.71, peak RSS = 1,123 MB, RunProc mean/max = 7.13/35
#   - IRQ Balance   : virtio2=8,598,889 (CPU0=1, CPU1=1,065k, CPU2..15=513k-562k)
#                     virtio3=8,360,648 (CPU0=2, CPU1=601k, CPU2..15=533k-577k)
#   - Notes         : -9.46 req/s (-1.77%), +30 ms RT, and +7.5s cnt-large RT vs PLANVIRTIO_03.
#                     Confirms OUT_XPS_RQS=1:1 conflicts with RFS-steered flows on vmx1
#                     by overriding xps_cpus back to the hardware RX queue.
PLANVIRTIO_05()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=( "${ALL_CPUS[@]}" );
	OUT_XPS_RQS=( "${ALL_CPUS[@]}" );

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_08 (Run M): R=1, I=0, SHARE_XPS=4/4, IN_XPS_RQS=(), OUT_XPS_RQS=()
# (Isolates SHARE_XPS=4 vs SHARE_XPS=1 against PLANVIRTIO_01 with xps_rxqs=0)
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 313,717 txns, 522.20 req/s, 1,832 ms mean RT, 0 errors
#   - HTML Report   : 522.45 req/s (10.00m), cnt-zero 787.9ms, cnt-large 64,506ms
#   - 0-10m Proxy   : 623,043 xacts, 9.12 GB out, 3,691.5s CPU (6.16 cores, 5.92 ms/xact)
#                     medDelta U/S/T = 8.24/3.82/12.09s, load1 med/max = 9.21/20.77
#   - Full Active   : 725s (2.1m drain to 0), 12.32 GB out, 3,860.0s CPU (5.32 cores),
#                     peak load1 = 20.77, peak RSS = 964 MB, RunProc mean/max = 7.18/44
#   - IRQ Balance   : virtio2=8,496,763 (CPU0=2, CPU1=1,030k, CPU2..15=422k-603k)
#                     virtio3=8,175,407 (CPU0=2, CPU1=855k, CPU2..15=452k-566k)
#   - Notes         : SHARE_XPS=4 with xps_rxqs=0 trailed PLANVIRTIO_03 by -13.69 req/s
#                     (-2.55%) with higher load1 (9.21/20.77 vs 7.28/10.53) and CPU1 OUT skew.
PLANVIRTIO_08()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=1
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=4;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=4;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=();
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_04 (Run I): R=0, I=0, SHARE_XPS=1/1, IN_XPS_RQS=ALL_CPUS (1:1), OUT_XPS_RQS=()
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test + full drain to 0):
#   - Client p-Test : 306,987 txns, 510.97 req/s, 1,877 ms mean RT, 0 errors
#   - HTML Report   : 510.89 req/s (10.00m), cnt-zero 849.3ms, cnt-large 57,694ms
#   - 0-10m Proxy   : 611,761 xacts, 8.61 GB out, 3,936.1s CPU (6.56 cores, 6.43 ms/xact)
#                     medDelta U/S/T = 8.38/3.99/12.45s, load1 med/max = 11.37/47.57
#   - Full Active   : 722s (2.2m drain to 0), 11.83 GB out, 4,097.2s CPU (5.67 cores),
#                     peak load1 = 47.57, peak RSS = 1,754 MB, RunProc mean/max = 8.47/100
#   - IRQ Balance   : virtio2=8,016,320 (CPU0=503k, CPU1=497k, CPU2..15=489k-512k)
#                     virtio3=7,807,477 (CPU0=495k, CPU1=494k, CPU2..15=472k-499k)
#   - Notes         : Severe regression vs PLANVIRTIO_03 (-24.9 req/s, +97 ms RT, +0.62 ms/xact,
#                     load1 spike to 47.57, RP max 100, RSS bloated to 1,754 MB).
#                     Confirms R=0 starves Core 0 housekeeping/timers/RCU under KVM VirtIO.
PLANVIRTIO_04()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=0
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=( "${ALL_CPUS[@]}" );
	OUT_XPS_RQS=();

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}

# PLANVIRTIO_06 (Run K): R=0, I=0, SHARE_XPS=1/1, IN_XPS_RQS=ALL_CPUS (1:1), OUT_XPS_RQS=ALL_CPUS (1:1)
# Observed (2026-12-01, 1000u realistic_1000.pg, 10m p-Test):
#   - Client p-Test : 1,090 txns, 1.79 req/s, 105,689 ms mean RT, 0 errors (CATASTROPHIC STALL)
#   - HTML Report   : 1.77 req/s (10.08m), cnt-zero 56,856ms, cnt-large 272,317ms
#   - 0-10m Proxy   : 2,203 xacts, 0.01 GB out, 9,519.2s CPU (15.87 cores @ 100.0% usr, 4,321 ms/xact)
#                     medDelta U/S/T = 31.99/0.00/32.00s, load1 med/max = 289.63/369.03
#   - Full Active   : 672s (stopped after 10m), 0.02 GB out, 10,674.9s CPU (15.89 cores),
#                     peak load1 = 383.01, peak RSS = 484 MB, RunProc mean/max = 269.3/457
#   - IRQ Balance   : virtio2=50,276 (CPU0=3,328), virtio3=26,212 (CPU0=3,743)
#   - Notes         : Catastrophic user-space livelock/lock-convoy (1600% CPU, load 383,
#                     161s SSL_accept handshakes). Combining R=0 (Core 0 unreserved) with
#                     both IN+OUT xps_rxqs=1:1 completely stalls VxSure under 1000-user burst.
#                     DO NOT USE R=0 on KVM/VirtIO.
PLANVIRTIO_06()
{
	MAX_RPS_FLOW_CNT=$(( 1 << 16 ));
	sysctl -w net.core.flow_limit_cpu_bitmap=$CPU_BITMAP
	sysctl -w net.core.flow_limit_table_len=$(( NETDEV_BUDGET * 4 ))

	local R=0
	local I=0
	local N=${#ALL_CPUS[@]}
	local usable=$(( N - R ))
	local x=0
	local ia=$R
	local oa=$R
	local ie=$usable

	x=$(( ( usable * I ) / 100 ))
	if [ "$x" -gt 0 ]; then
		ie=$(( usable - x ))
		oa=$(( R + ie ))
	fi
	echo "usable: $usable x: $x ie: $ie oa: $oa"

	SHARE[CPU_IN_IRQ]=1;
	SHARE[CPU_IN_RPS]=1;
	SHARE[CPU_IN_XPS]=1;
	SHARE[QUE_IN_RXQ]=1;

	SHARE[CPU_OUT_IRQ]=1;
	SHARE[CPU_OUT_RPS]=$(( usable ));
	SHARE[CPU_OUT_XPS]=1;
	SHARE[QUE_OUT_RXQ]=1;

	IN_IRQ_CPUS=( "${ALL_CPUS[@]:ia:ie}" );
	OUT_IRQ_CPUS=( "${ALL_CPUS[@]:oa:N}" );

	IN_RPS_CPUS=();
	OUT_RPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );
	OUT_XPS_CPUS=( "${ALL_CPUS[@]:R:N}" );

	IN_XPS_RQS=( "${ALL_CPUS[@]}" );
	OUT_XPS_RQS=( "${ALL_CPUS[@]}" );

	let IN_FLOW_COUNT=0;
	let OUT_FLOW_COUNT=32768;

	echo "IN_IRQ_CPUS: ${#IN_IRQ_CPUS[@]} [ ${IN_IRQ_CPUS[@]} ]"
	echo "OUT_IRQ_CPUS: ${#OUT_IRQ_CPUS[@]} [ ${OUT_IRQ_CPUS[@]} ]"
	return;
}
