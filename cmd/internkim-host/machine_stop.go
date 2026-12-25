package main

import (
	"context"
	"errors"
	"log"
	"os/exec"
	"strings"
	"time"

	"github.com/yeomyeonggeori/internkim/internal/companyhost"
	"github.com/yeomyeonggeori/internkim/internal/runtime/blueclaw"
	"github.com/yeomyeonggeori/internkim/internal/walstream"
)

func thisMachineIsStopping() bool {
	state, _ := exec.Command(blueclaw.SystemctlProgramName, "is-system-running").Output()
	return strings.TrimSpace(string(state)) == "stopping"
}

func keepABaseBackupAsTheMachineStops(ctx context.Context) error {
	layout, errorValue := thisMachine.find()
	if errorValue != nil {
		return errorValue
	}
	kept, errorValue := whatIsKeptOffTheBox(thisBox())
	if errorValue != nil {
		return errorValue
	}
	if !kept.holdsTheCompanyKey {
		return errors.New("this box does not hold the company key, so it keeps no base backup")
	}
	backup, errorValue := walstream.TakeBaseBackup(ctx, walstream.ReplicationConnection(layout), kept.destination, kept.keyring, companyhost.PackageVersion, time.Now())
	if errorValue != nil {
		return errorValue
	}
	log.Printf("kept the base backup %s of the company database as this machine stops, from %s to %s on timeline %d", backup.Name, backup.Start, backup.End, backup.Timeline)
	return nil
}
