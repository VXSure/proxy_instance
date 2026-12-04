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
