#!/bin/bash

DLOG="/var/log/vxsure/native/vxsure.log"

PCREGREP=`which pcregrep`
[ "x${PCREGREP}" == "x" ] && PCREGREP=`which pcre2grep`
[ "x${PCREGREP}" == "x" ] && echo "pcregrep: command not installed" && exit 1

ID=$1
LOG=$2

[ "x$2" == "x" ] && LOG="${DLOG}"

[ "x$LOG" == "x" ] && echo "LOG file not specified" && exit 1

[ ! -f $LOG ] && echo "$LOG not found" && exit 1

Z="\[$ID\]";
A='^.* ';
B=$Z; 
C='(.*(|\r\n))*(?<!\r)$';
X=$A$B$C; 

$PCREGREP -M -o -e "$X" $LOG

exit $?
