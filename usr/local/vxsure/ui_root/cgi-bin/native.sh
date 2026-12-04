#!/bin/bash
export PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
export LC_ALL=C

DLOG="/var/log/vxsure/native/vxsure.log"

PCREGREP=`which pcregrep`
[ "x${PCREGREP}" == "x" ] && PCREGREP=`which pcre2grep`
[ "x${PCREGREP}" == "x" ] && echo "pcregrep: command not installed" && exit 1

# ID is expected from the environment
LOG=$1

[ "x$1" == "x" ] && LOG="${DLOG}"
[ "x$LOG" == "x" ] && echo "LOG file not specified" && exit 1
[ ! -f $LOG ] && echo "$LOG not found" && exit 1

Z="\[$ID\]";
A='^.* ';
B=$Z; 
C='(.*(|\r\n))*(?<!\r)$';
X=$A$B$C; 

$PCREGREP -M -o -e "$X" $LOG

exit $?
