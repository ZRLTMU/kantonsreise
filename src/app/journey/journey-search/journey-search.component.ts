import { Component, OnInit } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';

import { SbbDialog } from '@sbb-esta/angular/dialog';

import * as OJP from 'ojp-sdk';

import { AppService } from '../../shared/services/app.service';
import { UserTripService } from '../../shared/services/user-trip.service';
import { DEFAULT_APP_STAGE, OJP_VERSION } from '../../config/constants';
import { LanguageService } from '../../shared/services/language.service';
import { JourneyConfirmationDialogComponent } from '../journey-confirmation-dialog/journey-confirmation-dialog.component';
import { TripRequestBuilder } from '../../shared/models/trip/trip-request';
import { TripPlace } from '../../shared/models/trip-place';
import { OJPHelpers } from '../../helpers/ojp-helpers';
import { AnyPlace, PlaceBuilder } from '../../shared/models/place/place-builder';
import { Trip } from '../../shared/models/trip/trip';

interface PreconfiguredStop {
  station: string
  station_id: string | null
  departure: string | null
  arrival: string | null
}

interface ResolvedStop extends PreconfiguredStop {
  place: AnyPlace
  departureDate: Date | null
  arrivalDate: Date | null
}

interface PreconfiguredSegment {
  index: number
  from: ResolvedStop
  to: ResolvedStop
  departureDate: Date
  arrivalDate: Date | null
}

interface PageModel {
  isInitializing: boolean
  isLoadingJourney: boolean
  isShowingFullRoute: boolean
  errorMessage: string | null
  currentSegment: PreconfiguredSegment | null
  currentStep: number
  totalSteps: number
  lastSaturday: Date | null
}

const PRECONFIGURED_ROUTE: PreconfiguredStop[] = [
  { station: 'Baar', station_id: '8502206', departure: '04:29', arrival: null },
  { station: 'Zürich HB', station_id: '8503000', departure: '05:08', arrival: '04:55' },
  { station: 'Aarau', station_id: '8502113', departure: '05:48', arrival: '05:35' },
  { station: 'Olten', station_id: '8500218', departure: '06:12', arrival: '05:57' },
  { station: 'Basel SBB', station_id: '8500010', departure: '07:03', arrival: '06:44' },
  { station: 'Biel/Bienne', station_id: '8504300', departure: '08:16', arrival: '08:10' },
  { station: 'Genf', station_id: null, departure: '10:12', arrival: '09:45' },
  { station: 'Martigny', station_id: '8501500', departure: '11:49', arrival: '11:42' },
  { station: 'Vevey', station_id: '8501200', departure: '12:32', arrival: '12:27' },
  { station: 'Palézieux', station_id: '8504014', departure: '13:00', arrival: '12:54' },
  { station: 'Luzern', station_id: '8505000', departure: '15:06', arrival: '15:01' },
  { station: 'Sarnen', station_id: null, departure: '15:29', arrival: '15:24' },
  { station: 'Stans', station_id: '8508391', departure: '16:36', arrival: '15:55' },
  { station: 'Flüelen', station_id: null, departure: '17:10', arrival: '17:03' },
  { station: 'Bellinzona', station_id: '8505213', departure: '18:13', arrival: '17:47' },
  { station: 'Arth-Goldau', station_id: '8505004', departure: '19:14', arrival: '19:09' },
  { station: 'Uznach', station_id: '8503116', departure: '20:18', arrival: '20:15' },
  { station: 'Sargans', station_id: '8509411', departure: '21:06', arrival: '20:58' },
  { station: 'Landquart', station_id: '8509002', departure: '21:39', arrival: '21:16' },
  { station: 'Sargans', station_id: '8509411', departure: '22:00', arrival: '21:50' },
  { station: 'St. Gallen', station_id: '8506302', departure: '23:30', arrival: '23:20' },
  { station: 'Strahlholz', station_id: null, departure: '00:00', arrival: '23:48' },
  { station: 'St. Gallen', station_id: '8506302', departure: '00:34', arrival: '00:21' },
  { station: 'Wil', station_id: null, departure: '01:03', arrival: '00:58' },
  { station: 'Winterthur', station_id: '8506000', departure: '01:32', arrival: '01:26' },
  { station: 'Schaffhausen', station_id: '8503424', departure: '02:07', arrival: '02:00' },
  { station: 'Bülach', station_id: '8503400', departure: '02:37', arrival: '02:33' },
  { station: 'Zürich HB', station_id: '8503000', departure: '03:14', arrival: '03:00' },
  { station: 'Thalwil', station_id: '8503202', departure: null, arrival: '03:30' },
];

@Component({
  selector: 'journey-search',
  templateUrl: './journey-search.component.html',
  styleUrls: ['./journey-search.component.scss'],
})
export class JourneySearchComponent implements OnInit {
  public queryParams: Record<string, string>;
  public model: PageModel;

  private segments: PreconfiguredSegment[];
  private hasMarkedInitialLocations: boolean;
  private collectedTrips: Trip[];

  constructor(
    private appService: AppService,
    public userTripService: UserTripService,
    private languageService: LanguageService,
    private sanitizer: DomSanitizer,
    private popover: SbbDialog,
  ) {
    this.queryParams = {};
    this.segments = [];
    this.hasMarkedInitialLocations = false;
    this.collectedTrips = [];
    this.model = {
      isInitializing: true,
      isLoadingJourney: false,
      isShowingFullRoute: false,
      errorMessage: null,
      currentSegment: null,
      currentStep: 0,
      totalSteps: PRECONFIGURED_ROUTE.length - 1,
      lastSaturday: null,
    };
  }

  async ngOnInit(): Promise<void> {
    this.appService.setTitle('TripRequest');
    this.refreshQueryParams();

    this.userTripService.stageChanged.subscribe(newStage => {
      if (newStage !== DEFAULT_APP_STAGE) {
        this.queryParams['stage'] = newStage;
      } else {
        delete this.queryParams['stage'];
      }
    });

    this.userTripService.updateAppStage(OJPHelpers.computeAppStage());

    try {
      const resolvedStops = await this.resolveRouteStops();
      this.segments = this.buildSegments(resolvedStops);

      if (this.segments.length === 0) {
        this.model.errorMessage = 'No configured journey segments are available.';
        return;
      }

      await this.loadSegment(0);
    } catch (error) {
      console.error(error);
      this.model.errorMessage = 'The predefined route could not be loaded.';
    } finally {
      this.model.isInitializing = false;
    }
  }

  public formatJourneyDate(date: Date | null): string {
    if (date === null) {
      return 'n/a';
    }

    const day = date.toLocaleDateString('en-CH', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
    const time = OJP.DateHelpers.formatTimeHHMM(date);

    return `${day} ${time}`;
  }

  private refreshQueryParams() {
    const currentQueryParams = new URLSearchParams(document.location.search);
    const userVersion = currentQueryParams.get('v');
    if (userVersion) {
      this.queryParams['v'] = userVersion;
    }
  }

  private async resolveRouteStops(): Promise<ResolvedStop[]> {
    const sdk = this.userTripService.createOJP_SDK_Instance(this.languageService.language);
    const routeDate = this.computeLastSaturday();
    this.model.lastSaturday = routeDate;

    let lastEventDate: Date | null = null;

    const resolvedStops: ResolvedStop[] = [];
    for (const stop of PRECONFIGURED_ROUTE) {
      const place = await this.resolvePlace(stop, sdk);
      const arrivalDate = this.computeChronologicalDate(routeDate, stop.arrival, lastEventDate);
      if (arrivalDate !== null) {
        lastEventDate = arrivalDate;
      }

      const departureDate = this.computeChronologicalDate(routeDate, stop.departure, lastEventDate);
      if (departureDate !== null) {
        lastEventDate = departureDate;
      }

      resolvedStops.push({
        ...stop,
        place,
        arrivalDate,
        departureDate,
      });
    }

    return resolvedStops;
  }

  private async resolvePlace(stop: PreconfiguredStop, sdk: OJP.AnySDK): Promise<AnyPlace> {
    const request = stop.station_id
      ? sdk.requests.LocationInformationRequest.initWithPlaceRef(stop.station_id, 10)
      : sdk.requests.LocationInformationRequest.initWithLocationName(stop.station, ['stop'], 10);

    const response = await request.fetchResponse(sdk);
    if (!response.ok) {
      throw new Error(`Location lookup failed for ${stop.station}`);
    }

    const placeResults = OJPHelpers.parseAnyPlaceResult(OJP_VERSION, response);
    const placeResult = placeResults[0] ?? null;
    if (placeResult === null) {
      throw new Error(`Location lookup returned no places for ${stop.station}`);
    }

    const place = PlaceBuilder.initWithPlaceResultSchema(OJP_VERSION, placeResult);
    if (place === null) {
      throw new Error(`Location parsing failed for ${stop.station}`);
    }

    return place;
  }

  private buildSegments(stops: ResolvedStop[]): PreconfiguredSegment[] {
    const segments: PreconfiguredSegment[] = [];

    for (let idx = 0; idx < stops.length - 1; idx++) {
      const from = stops[idx];
      const to = stops[idx + 1];
      const departureDate = from.departureDate ?? from.arrivalDate;

      if (departureDate === null) {
        throw new Error(`Missing departure time for ${from.station}`);
      }

      segments.push({
        index: idx,
        from,
        to,
        departureDate,
        arrivalDate: to.arrivalDate ?? to.departureDate,
      });
    }

    return segments;
  }

  private computeLastSaturday(): Date {
    const routeDate = new Date();
    routeDate.setHours(0, 0, 0, 0);

    const dayOfWeek = routeDate.getDay();
    const daysSinceSaturday = (dayOfWeek + 1) % 7;
    routeDate.setDate(routeDate.getDate() - daysSinceSaturday);

    return routeDate;
  }

  private computeChronologicalDate(baseDate: Date, timeValue: string | null, previousDate: Date | null): Date | null {
    if (timeValue === null) {
      return null;
    }

    const [hours, minutes] = timeValue.split(':').map(value => parseInt(value, 10));
    const result = new Date(baseDate);
    result.setHours(hours, minutes, 0, 0);

    while (previousDate !== null && result.getTime() < previousDate.getTime()) {
      result.setDate(result.getDate() + 1);
    }

    return result;
  }

  private async loadSegment(segmentIdx: number): Promise<void> {
    const segment = this.segments[segmentIdx];
    this.model.currentSegment = segment;
    this.model.currentStep = segmentIdx + 1;
    this.model.isShowingFullRoute = false;
    this.model.errorMessage = null;
    this.model.isLoadingJourney = true;

    this.userTripService.applyScriptedTripStep(
      TripPlace.initWithPlace(segment.from.place),
      TripPlace.initWithPlace(segment.to.place),
      new Date(segment.departureDate),
    );

    if (!this.hasMarkedInitialLocations) {
      this.userTripService.markInitialLocationsLoaded();
      this.hasMarkedInitialLocations = true;
    }

    const sdk = this.userTripService.createOJP_SDK_Instance(this.languageService.language);
    const request = TripRequestBuilder.computeTripRequest(this.userTripService, sdk, true);

    if (request === null) {
      this.model.isLoadingJourney = false;
      this.model.errorMessage = 'The current journey segment is missing a valid origin or destination.';
      return;
    }

    try {
      const response = await request.fetchResponse(sdk);
      this.userTripService.tripRequestFinished.emit(request.requestInfo);

      if (!response.ok) {
        this.userTripService.updateTrips([]);
        this.userTripService.mapActiveTripSelected.emit(null);
        this.model.errorMessage = `OJP returned an error for ${segment.from.station} to ${segment.to.station}.`;
      } else {
        const trips = TripRequestBuilder.parseTrips(this.sanitizer, response);
        const trip = trips[0] ?? null;

        if (trip === null) {
          this.userTripService.updateTrips([]);
          this.userTripService.mapActiveTripSelected.emit(null);
          this.model.errorMessage = `No journey was found for ${segment.from.station} to ${segment.to.station}.`;
        } else {
          this.collectedTrips.push(trip);
          this.userTripService.updateTrips([trip]);
          void this.userTripService.fetchFares(this.languageService.language);
        }
      }
    } catch (error) {
      console.error(error);
      this.userTripService.updateTrips([]);
      this.userTripService.mapActiveTripSelected.emit(null);
      this.model.errorMessage = `The request failed for ${segment.from.station} to ${segment.to.station}.`;
    } finally {
      this.model.isLoadingJourney = false;
    }

    await this.openConfirmationDialog(segmentIdx);
  }

  private async openConfirmationDialog(segmentIdx: number): Promise<void> {
    const segment = this.segments[segmentIdx];
    const isLastSegment = segmentIdx === this.segments.length - 1;

    const title = isLastSegment ? 'Route complete' : `Journey ${segmentIdx + 1} confirmed`;
    const message = this.model.errorMessage
      ? `${this.model.errorMessage} Confirm to continue ${isLastSegment ? 'and finish the route.' : 'with the next journey.'}`
      : `${segment.from.station} ${OJP.DateHelpers.formatTimeHHMM(segment.departureDate)} -> ${segment.to.station} ${segment.arrivalDate ? OJP.DateHelpers.formatTimeHHMM(segment.arrivalDate) : 'n/a'}`
        + (isLastSegment ? '. Confirm to finish the route.' : '. Confirm to load the next journey.');
    const confirmLabel = isLastSegment ? 'Finish' : 'Show next journey';

    await new Promise<void>(resolve => {
      const dialogRef = this.popover.open(JourneyConfirmationDialogComponent, {
        disableClose: true,
        width: '28rem',
      });

      dialogRef.afterOpened().subscribe(() => {
        const dialog = dialogRef.componentInstance as JourneyConfirmationDialogComponent;
        dialog.title = title;
        dialog.message = message;
        dialog.confirmLabel = confirmLabel;
        dialog.confirmed.subscribe(() => {
          dialogRef.close();
          resolve();
        });
      });
    });

    if (!isLastSegment) {
      await this.loadSegment(segmentIdx + 1);
      return;
    }

    this.showCollectedTrips();
  }

  private showCollectedTrips() {
    this.model.isShowingFullRoute = true;
    this.model.currentStep = this.model.totalSteps;
    this.model.currentSegment = null;
    this.userTripService.disableJourneyPagination = true;

    const firstSegment = this.segments[0] ?? null;
    const lastSegment = this.segments[this.segments.length - 1] ?? null;
    if (firstSegment && lastSegment) {
      this.userTripService.fromTripPlace = TripPlace.initWithPlace(firstSegment.from.place);
      this.userTripService.toTripPlace = TripPlace.initWithPlace(lastSegment.to.place);
      this.userTripService.updateDepartureDateTime(new Date(firstSegment.departureDate));
      this.userTripService.locationsUpdated.emit();
      this.userTripService.updateURLs();
    }

    if (this.collectedTrips.length === 0) {
      this.userTripService.updateTrips([]);
      this.userTripService.mapActiveTripSelected.emit(null);
      return;
    }

    this.userTripService.updateTrips(this.collectedTrips);
    void this.userTripService.fetchFares(this.languageService.language);
  }
}
