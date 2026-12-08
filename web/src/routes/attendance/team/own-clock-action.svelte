<script lang="ts">
 import { myAttendanceToday } from '$lib/attendance/my-attendance-today.svelte';
 import { Button } from '$lib/components/ui/button';
 import * as ButtonGroup from '$lib/components/ui/button-group';
 import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
 import ColorMarker from '$lib/components/color-marker.svelte';
 import * as AlertDialog from '$lib/components/ui/alert-dialog';
 import * as Select from '$lib/components/ui/select';
 import LoaderIcon from '@lucide/svelte/icons/loader-circle';
 import { createPageText } from '$lib/i18n/page-text.svelte';
 import { attendanceText } from '../text';
 const text = createPageText(attendanceText);
 let earlyOpen = $state(false);
 let priorOpen = $state(false);
 let selectedLocation = $state('');
 let closeTime = $state('');
 const fieldID = $props.id();
 const selectedLocationEntry = $derived(myAttendanceToday.locations.find(location=>location.id===selectedLocation));
 const otherLocations = $derived(myAttendanceToday.locations.filter(location=>location.id!==myAttendanceToday.currentLocationID));
 const isUnavailable = $derived(!myAttendanceToday.summary || myAttendanceToday.isSubmitting || myAttendanceToday.isShowingStored);
 const validLocation = $derived(myAttendanceToday.locations.some(location=>location.id===selectedLocation));
 $effect(() => {
  const locations = myAttendanceToday.locations;
  if (locations.some(location=>location.id===selectedLocation)) return;
  selectedLocation = locations.find(location=>location.isDefault)?.id ?? (locations.length===1?locations[0].id:'');
 });
 async function clock(confirmed = false) {
  try {await myAttendanceToday.clock(myAttendanceToday.nextKind, selectedLocation, confirmed);} catch {}
 }
 function continueClockIn() {
  if (myAttendanceToday.activeLeave) earlyOpen = true;
  else if (myAttendanceToday.clockInNobodyClosed) priorOpen = true;
  else void clock();
 }
 function beginClock() {
  if (myAttendanceToday.isSubmitting) return;
  if (myAttendanceToday.nextKind === 'clock_out') {void clock();return;}
  if (!validLocation) return;
  continueClockIn();
 }
 async function moveTo(locationID: string) {
  try {await myAttendanceToday.clock('clock_in', locationID);} catch {}
 }
 async function closeAndClockIn() {
  try {await myAttendanceToday.closeAndClockIn(closeTime, selectedLocation);priorOpen = false;closeTime = '';} catch {}
 }
</script>
<div class="flex w-full flex-col gap-2 sm:w-auto sm:items-end">
 {#if myAttendanceToday.nextKind === 'clock_in' && myAttendanceToday.locations.length===0}<p role="alert" class="text-xs text-destructive">{text.noConfiguredWorkLocation}</p>{/if}
 <ButtonGroup.Root class="w-full sm:w-auto">
  {#if myAttendanceToday.nextKind === 'clock_in' && myAttendanceToday.locations.length > 1}
   <Select.Root type="single" bind:value={selectedLocation} disabled={myAttendanceToday.isSubmitting}>
    <Select.Trigger class="min-w-0 flex-1 sm:w-32 sm:flex-none" aria-label={text.location}>
     <span class="flex min-w-0 items-center gap-2"><ColorMarker color={selectedLocationEntry?.color} /><span class="truncate">{selectedLocationEntry?.name ?? text.location}</span></span>
    </Select.Trigger>
    <Select.Content><Select.Group>{#each myAttendanceToday.locations as location (location.id)}<Select.Item value={location.id} label={location.name}><ColorMarker color={location.color} />{location.name}</Select.Item>{/each}</Select.Group></Select.Content>
   </Select.Root>
  {:else if myAttendanceToday.nextKind === 'clock_out' && otherLocations.length > 0 && myAttendanceToday.locations.length > 1}
   <DropdownMenu.Root>
    <DropdownMenu.Trigger disabled={isUnavailable}>
     {#snippet child({ props })}<Button {...props} variant="outline" class="flex-1 sm:flex-none">{text.moveWorkLocation}</Button>{/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Content align="end">
     {#each otherLocations as location (location.id)}<DropdownMenu.Item onSelect={() => void moveTo(location.id)}><ColorMarker color={location.color} />{location.name}</DropdownMenu.Item>{/each}
    </DropdownMenu.Content>
   </DropdownMenu.Root>
  {/if}
  <Button class="flex-1 sm:flex-none sm:px-4" onclick={beginClock} disabled={isUnavailable || (myAttendanceToday.nextKind==='clock_in' && !validLocation)}>
   {#if myAttendanceToday.isSubmitting}<LoaderIcon class="size-4 animate-spin" />{/if}
   {myAttendanceToday.nextKind === 'clock_out' ? text.clockOut : text.clockIn}
  </Button>
 </ButtonGroup.Root>
 {#if myAttendanceToday.clockFailure}<p role="alert" class="max-w-sm text-xs text-destructive">{myAttendanceToday.clockFailure}</p>{/if}
</div>

<AlertDialog.Root bind:open={earlyOpen}><AlertDialog.Content><AlertDialog.Header><AlertDialog.Title>{text.earlyReturnConfirmTitle}</AlertDialog.Title><AlertDialog.Description>{text.earlyReturnConfirmDescriptionTemplate.replace('{endTime}',myAttendanceToday.activeLeave?.endTime ?? '')}</AlertDialog.Description></AlertDialog.Header><AlertDialog.Footer><AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel><AlertDialog.Action onclick={()=>void clock(true)} disabled={myAttendanceToday.isSubmitting}>{text.earlyReturnConfirmAction}</AlertDialog.Action></AlertDialog.Footer></AlertDialog.Content></AlertDialog.Root>
<AlertDialog.Root bind:open={priorOpen}><AlertDialog.Content><AlertDialog.Header><AlertDialog.Title>{text.clockOutNobodyRecordedTitle}</AlertDialog.Title><AlertDialog.Description>{text.clockOutNobodyRecordedDescriptionTemplate.replace('{date}',myAttendanceToday.clockInNobodyClosed?.localDate ?? '').replace('{time}',myAttendanceToday.clockInNobodyClosed?.localTime ?? '')}</AlertDialog.Description></AlertDialog.Header><label class="grid gap-2 text-sm" for={fieldID}>{text.clockOutNobodyRecordedLabel}<input id={fieldID} class="h-9 rounded-md border bg-background px-3" type="time" bind:value={closeTime} required /></label><AlertDialog.Footer><AlertDialog.Cancel>{text.cancel}</AlertDialog.Cancel><AlertDialog.Action onclick={closeAndClockIn} disabled={!closeTime || myAttendanceToday.isSubmitting}>{text.clockOutNobodyRecordedAction}</AlertDialog.Action></AlertDialog.Footer></AlertDialog.Content></AlertDialog.Root>
