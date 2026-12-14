import React, { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { type GetServerSidePropsContext, type GetServerSidePropsResult } from 'next';
import type { User, Session } from "next-auth";
import { getServerSession } from "next-auth/next"
import { authOptions } from '~/pages/api/auth/[...nextauth]'

import { useRouter } from "next/router";

import TopBar from "~/components/beheer/TopBar";
import { renderLeftMenu } from "~/utils/renderLeftMenu";

// import AbonnementenComponent from '~/components/beheer/abonnementen';
import AbonnementsvormenComponent from '~/components/beheer/abonnementsvormen';
import AccountsComponent from '~/components/beheer/accounts';
import ApisComponent from '~/components/beheer/apis';
import ArticlesComponent from '~/components/beheer/articles';
import BarcodereeksenComponent from '~/components/beheer/barcodereeksen';
import GemeenteComponent from '~/components/beheer/contacts/gemeente';
import ExploitantComponent from '~/components/beheer/contacts/exploitant';
import DataproviderComponent from '~/components/beheer/contacts/dataprovider';
import DocumentsComponent from '~/components/beheer/documenten';
import ExportComponent from '~/components/beheer/exports';
import FaqComponent from '~/components/beheer/faq';
import HomeInfoComponent from '~/components/beheer/home';
import LogboekComponent from '~/components/beheer/logboek';
import FietsenstallingenComponent from '~/components/beheer/fietsenstallingen';
import BuurtstallingenComponent from '~/components/beheer/buurtstallingen';
import PresentationsComponent from '~/components/beheer/presentations';
// import ProductsComponent from '~/components/beheer/producten';
import ReportComponent from '~/components/beheer/reports';
import SettingsComponent from '~/components/beheer/settings';
import UsersComponent from '~/components/beheer/users';
import DatabaseComponent from '~/components/beheer/database';
import TariefcodesTableComponent from '~/components/beheer/database/TariefcodesTable';
import DatabaseExport from '~/components/beheer/database/DatabaseExport';
import DatabaseModules from '~/components/beheer/database/DatabaseModules';
import DatabaseCBSGemeentecodes from '~/components/beheer/database/DatabaseCBSGemeentecodes';
import BulkreserveringenTable from '~/components/beheer/database/BulkreserveringenTable';
import ExploreUsersComponent from '~/components/ExploreUsersComponent';
import WachtrijMonitorComponent from '~/components/wachtrij/WachtrijMonitorComponent';
import NsKoppelingComponent from '~/components/beheer/ns-koppeling';
import StallingsschermenComponent from '~/components/beheer/stallingsschermen';
import PrivacyBeheerComponent from '~/components/beheer/privacy';
import AzureKostenComponent from '~/components/beheer/azure-kosten';
import AchtergrondtakenComponent from '~/components/beheer/achtergrondtaken';
import TestOmgeving from '~/components/beheer/test-omgeving/TestOmgeving';
import StallingstatusOverviewComponent from '~/components/beheer/stallingstatus/StallingstatusOverview';
import StallingstatusDetailComponent from '~/components/beheer/stallingstatus/StallingstatusDetail';

import { VSMenuTopic } from "~/types/index";
import { VSSecurityTopic } from "~/types/securityprofile";
import { userHasRight } from "~/types/utils";
import type { VSmodules_contacts } from "~/types/modules-contacts";

// import Styles from "~/pages/content.module.css";
import { useSession } from "next-auth/react";
// import ExploreLeftMenuComponent from '~/components/ExploreLeftMenuComponent';


import GemeenteEdit from '~/components/contact/GemeenteEdit';
import DatabaseApiTest from '~/components/beheer/test/DatabaseApiTest';
import { useFietsenstallingtypen } from '~/hooks/useFietsenstallingtypen';
import { useGemeentenInLijst } from '~/hooks/useGemeenten';
import { useFietsenstallingenCompact } from '~/hooks/useFietsenstallingenCompact';
import { useExploitanten } from '~/hooks/useExploitanten';
import ExploitantEdit from '~/components/contact/ExploitantEdit';
import { setActiveMunicipalityInfo } from '~/store/adminSlice';
import { useDispatch } from 'react-redux';
import { getMunicipalityById } from '~/utils/municipality';
import { VSContact } from '~/types/contacts';

// Access Denied Component
const AccessDenied: React.FC = () => {
  const [showComponent, setShowComponent] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setShowComponent(true);
    }, 4000); // 4 seconds

    return () => clearTimeout(timer);
  }, []);

  if (!showComponent) {
    return <></>;
  }

  return (
    <div className="flex items-center justify-center min-h-screen bg-gray-50">
      <div className="max-w-md w-full bg-white shadow-lg rounded-lg p-6">
        <div className="text-center">
          <div className="mx-auto flex items-center justify-center h-12 w-12 rounded-full bg-red-100">
            <svg className="h-6 w-6 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4c-.77-.833-1.964-.833-2.732 0L3.732 16.5c-.77.833.192 2.5 1.732 2.5z" />
            </svg>
          </div>
          <h3 className="mt-4 text-lg font-medium text-gray-900">Toegang Geweigerd</h3>
          <p className="mt-2 text-sm text-gray-500">
            U heeft geen rechten om deze pagina te bekijken. Neem contact op met uw beheerder als u denkt dat dit een fout is.
          </p>
        </div>
      </div>
    </div>
  );
};

//   .ContentPage_Body h2 {
//     font-size: 1.1em;
//     font-weight: bold;
//   }
//   .ContentPage_Body ul {
//       list-style-type: disc;
//   }
//   .ContentPage_Body ul,
//   .ContentPage_Body ol {
//     margin: 1em 0;
//       padding: 0 0 0 40px;
//       margin-left: 0;
//     padding-left: 1em;
//   }
//   .ContentPage_Body li {
//     display: list-item;
//   }
//   .ContentPage_Body a {
//       text-decoration: underline;
//   }
//   .ContentPage_Body strong {
//       font-weight: bold;
//   }
//   .ContentPage_Body p {
//       margin-top: 5px;
//       margin-bottom: 15px;
//   }


export const getServerSideProps = async (context: GetServerSidePropsContext): Promise<GetServerSidePropsResult<BeheerPageProps>> => {
  const session = await getServerSession(context.req, context.res, authOptions) as Session;

  // Check if there is no session (user not logged in)
  if (!session) {
    const redirect = context.resolvedUrl || "/beheer";
    const email = typeof context.query.email === "string" ? context.query.email : "";
    const loginWithCodeUrl = `/login-with-code?redirect=${encodeURIComponent(redirect)}${email ? `&email=${encodeURIComponent(email)}` : ""}`;
    return { redirect: { destination: loginWithCodeUrl, permanent: false } };
  }

  return { props: {} };
};

export type BeheerPageProps = {
  // currentUser?: User;
  // selectedContactID?: string;
  // fietsenstallingtypen: VSFietsenstallingType[];
};

const BeheerPage: React.FC<BeheerPageProps> = ({
  // currentUser,
  //fietsenstallingtypen
}) => {
  const dispatch = useDispatch();

  const queryRouter = useRouter();
  const { data: session, update: updateSession } = useSession();

  const selectedContactID = session?.user?.activeContactId || "";
  
  const { gemeenten, isLoading: gemeentenLoading, error: gemeentenError, reloadGemeenten } = useGemeentenInLijst();
  const { exploitanten, isLoading: exploitantenLoading, error: exploitantenError, reloadExploitanten } = useExploitanten(selectedContactID);
  const { fietsenstallingen: bikeparks, isLoading: bikeparksLoading, error: bikeparksError, reloadFietsenstallingen } = useFietsenstallingenCompact(selectedContactID);
  const { fietsenstallingtypen, isLoading: fietsenstallingtypenLoading, error: fietsenstallingtypenError, reloadFietsenstallingtypen } = useFietsenstallingtypen();

  const showAbonnementenRapporten = true;
  const [hasAbonnementenModule, setHasAbonnementenModule] = useState(false);
  const [hasFmsModule, setHasFmsModule] = useState(false);
  const [hasBuurtstallingenModule, setHasBuurtstallingenModule] = useState(false);

  const firstDate = new Date("2018-03-01");

  // Use yesterday as the last date since there's no data for today in the cache
  const lastDate = new Date();
  lastDate.setDate(lastDate.getDate() - 1);
  lastDate.setHours(0, 0, 0, 0); // set time to midnight

  let activecomponent: VSMenuTopic | undefined = VSMenuTopic.Home;

  const validTopics = Object.values(VSMenuTopic) as string[];
  const activeComponentQuery = Array.isArray(queryRouter.query.activecomponent) ? queryRouter.query.activecomponent[0] : queryRouter.query.activecomponent;
  if (
    activeComponentQuery &&
    typeof activeComponentQuery === 'string' &&
    validTopics.includes(activeComponentQuery)
  ) {
    activecomponent = activeComponentQuery as VSMenuTopic;
  }

  // Set activeMunicipalityInfo in redux
  useEffect(() => {
    setActiveMunicipalityInfoInRedux(selectedContactID);
  }, [selectedContactID]);

  const setActiveMunicipalityInfoInRedux = async (contactID: string) => {
    const municipality = await getMunicipalityById(contactID) as unknown as VSContact;
    if (municipality) {
      dispatch(setActiveMunicipalityInfo(municipality));
    }
  }

  const handleSelectComponent = (componentKey: VSMenuTopic) => {
    try {
      // If navigating to fietsenstallingen, clear any existing parking ID from the URL
      if (componentKey === VSMenuTopic.Fietsenstallingen) {
        queryRouter.push(`/beheer/${componentKey}`);
      } else {
        queryRouter.push(`/beheer/${componentKey}`);
      }
    } catch (error) {
      console.error("Error in handleSelectComponent:", error);
    }
  };

  const handleSelectGemeente = async (organisatieID: string) => {
    try {
      if (!session) return;

      const response = await fetch('/api/security/switch-contact', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ contactId: organisatieID })
      });

      if (!response.ok) {
        alert("Het wisselen van contact is niet gelukt");
        return;
      }

      // Get user from response
      const { user } = await response.json();
      
      // Update the session with new user data
      const newSession = await updateSession({
        ...session,
        user
      });

      // Replace current page with home page, which will trigger a full reload
      queryRouter.replace('/beheer/home');

    } catch (error) {
      console.error("Error switching contact:", error);
    }
  };

  const gemeentenaam = gemeenten?.find(gemeente => gemeente.ID === selectedContactID)?.CompanyName || "";
  const exploitantnaam = exploitanten?.find(exploitant => exploitant.ID === selectedContactID)?.CompanyName || "";

  const contacts = [
    { ID: "1", CompanyName: "Fietsberaad", ItemType: "admin" },
    ...gemeenten.map(gemeente => ({ID: gemeente.ID, CompanyName: gemeente.CompanyName || "Gemeente " + gemeente.ID, ItemType: "organizations"})),
    ...exploitanten.map(exploitant => ({ID: exploitant.ID, CompanyName: exploitant.CompanyName || "Exploitant " + exploitant.ID, ItemType: "exploitant"}))
  ];

  useEffect(() => {
    let cancelled = false;

    const ensureModuleState = async () => {
      if (!selectedContactID) {
        setHasAbonnementenModule(false);
        setHasFmsModule(false);
        setHasBuurtstallingenModule(false);
        return;
      }

      if (selectedContactID === "1") {
        setHasAbonnementenModule(true);
        setHasFmsModule(true);
        setHasBuurtstallingenModule(false);
        return;
      }

      try {
        const response = await fetch(`/api/protected/modules_contacts?contactId=${selectedContactID}`);
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          const msg = (data as { error?: string })?.error ?? response.statusText;
          throw new Error(`Failed to fetch modules for ${selectedContactID}: ${response.status} ${msg}`);
        }
        const modules = data as VSmodules_contacts[];
        if (!cancelled) {
          setHasAbonnementenModule(modules.some(module => module.ModuleID === "abonnementen"));
          setHasFmsModule(modules.some(module => module.ModuleID === "fms"));
          setHasBuurtstallingenModule(modules.some(module => module.ModuleID === "buurtstallingen"));
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Error fetching modules for contact:", error);
          setHasAbonnementenModule(false);
          setHasFmsModule(false);
          setHasBuurtstallingenModule(false);
        }
      }
    };

    ensureModuleState();

    return () => {
      cancelled = true;
    };
  }, [selectedContactID]);

  // Handle redirect for old report route
  useEffect(() => {
    if (activecomponent === VSMenuTopic.Report) {
      queryRouter.replace('/beheer/report/afgeronde-transacties');
    }
  }, [activecomponent, queryRouter]);

  const renderComponent = () => {
    try {
      let selectedComponent = undefined;
      
      // Check user rights for Fietsenstallingen access
      const hasFietsenstallingenAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.instellingen_fietsenstallingen_admin);
      const hasFietsenstallingenBeperkt = userHasRight(session?.user?.securityProfile, VSSecurityTopic.instellingen_fietsenstallingen_beperkt);
      const hasFietsenstallingenAccess = hasFietsenstallingenAdmin || hasFietsenstallingenBeperkt;
      const hasAbonnementsvormenRights = userHasRight(session?.user?.securityProfile, VSSecurityTopic.abonnementsvormen_beheerrecht);
      const hasAbonnementsvormenAccess = hasAbonnementsvormenRights && hasAbonnementenModule;
      const hasFmsServices = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fmsservices);
      const hasFmsPermitsAccess = hasFmsServices && hasFmsModule && selectedContactID !== "1";
      const hasBuurtstallingenAccess = userHasRight(session?.user?.securityProfile, VSSecurityTopic.buurtstallingen_beheer) && hasBuurtstallingenModule;
      const hasDocumentenAccess = userHasRight(session?.user?.securityProfile, VSSecurityTopic.abonnementsvormen_beheerrecht) && (hasAbonnementenModule || hasBuurtstallingenModule);
      const hasFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
      
      switch (activecomponent) {
        case VSMenuTopic.Home:
          selectedComponent = <HomeInfoComponent gemeentenaam={gemeentenaam||exploitantnaam} />;
          break;
        case VSMenuTopic.Report:
          // This route is now handled by /beheer/report/[chartType].tsx
          // Show loading while redirecting
          selectedComponent = <div className="flex items-center justify-center h-full">Redirecting...</div>;
          break;
        case VSMenuTopic.ArticlesPages:
          // Same gate as Website beheer menu + articles API write checks
          const hasInstellingenSiteContent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.instellingen_site_content_pages);
          const hasArticlesFietsberaadAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasArticlesFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasInstellingenSiteContent && !hasArticlesFietsberaadAdmin && !hasArticlesFietsberaadSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <ArticlesComponent/>
          }
          break;
        case VSMenuTopic.Faq:
          // Check if user has access to site content
          const hasFaqSiteContent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.instellingen_site_content_faq);
          if (!hasFaqSiteContent) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <FaqComponent />;
          }
          break;
        case VSMenuTopic.Database:
          // Check if user has access to reports (database is used for report cache management)
          const hasDatabaseRapportages = userHasRight(session?.user?.securityProfile, VSSecurityTopic.rapportages);
          if (!hasDatabaseRapportages) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <DatabaseComponent bikeparks={bikeparks} firstDate={firstDate} lastDate={lastDate} />;
          }
          break;
        case VSMenuTopic.Tariefcodes:
          // Check if user has fietsberaad_admin or fietsberaad_superadmin rights
          const hasFietsberaadAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasFietsberaadAdmin && !hasFietsberaadSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <TariefcodesTableComponent />;
          }
          break;
        case VSMenuTopic.DatabaseExport:
          // Check if user has fietsberaad_admin or fietsberaad_superadmin rights
          const hasDatabaseExportFietsberaadAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasDatabaseExportFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasDatabaseExportFietsberaadAdmin && !hasDatabaseExportFietsberaadSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <DatabaseExport />;
          }
          break;
        case VSMenuTopic.DatabaseModules:
          // Check if user has fietsberaad_admin or fietsberaad_superadmin rights
          const hasDatabaseModulesFietsberaadAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasDatabaseModulesFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasDatabaseModulesFietsberaadAdmin && !hasDatabaseModulesFietsberaadSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <DatabaseModules />;
          }
          break;
        case VSMenuTopic.DatabaseCBSGemeentecodes:
          // Check if user has fietsberaad_admin or fietsberaad_superadmin rights
          const hasDatabaseCBSFietsberaadAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasDatabaseCBSFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasDatabaseCBSFietsberaadAdmin && !hasDatabaseCBSFietsberaadSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <DatabaseCBSGemeentecodes />;
          }
          break;
        case VSMenuTopic.Export:
          // Check if user has access to reports (export is report-related)
          const hasExportRapportages = userHasRight(session?.user?.securityProfile, VSSecurityTopic.rapportages);
          if (!hasExportRapportages) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <ExportComponent
              gemeenteID={selectedContactID}
              gemeenteName={gemeentenaam}
              firstDate={firstDate}
              lastDate={lastDate}
              bikeparks={bikeparks || []}
            />;
          }
          break;
        case VSMenuTopic.Documents:
          selectedComponent = hasDocumentenAccess ? <DocumentsComponent /> : <AccessDenied />;
          break;
        case VSMenuTopic.ContactsGemeenten:
        case VSMenuTopic.Contactpersonen:
          selectedComponent = (
            <GemeenteComponent fietsenstallingtypen={fietsenstallingtypen || []}/>
          );
          break;
        case VSMenuTopic.ContactsExploitanten:
          selectedComponent = <ExploitantComponent contactID={selectedContactID} canManageExploitants={selectedContactID==="1"} canAddRemoveExploitants={selectedContactID!=="1"} />;
          break;
        case VSMenuTopic.ContactsDataproviders:
          selectedComponent = <DataproviderComponent />;
          break;
        case VSMenuTopic.ExploreUsers:
          selectedComponent = <ExploreUsersComponent />;
          break;
        // case VSMenuTopic.ExploreUsersColdfusion:
        //   selectedComponent = <ExploreUsersComponentColdfusion />;
        //   break;
        case VSMenuTopic.Wachtrij:
          selectedComponent = <WachtrijMonitorComponent />;
          break;
        case VSMenuTopic.Logboek:
          selectedComponent = <LogboekComponent />;
          break;
        case VSMenuTopic.UsersGebruikersbeheerFietsberaad:
          selectedComponent = (
            <UsersComponent
              siteID={"1"}
              contacts={contacts}
              initialEditUserId={
                queryRouter.query.id && typeof queryRouter.query.id === "string"
                  ? queryRouter.query.id
                  : undefined
              }
            />
          );
          break;
        case VSMenuTopic.UsersGebruikersbeheerGemeente:
          selectedComponent = <UsersComponent siteID={selectedContactID} contacts={contacts} />;
          break;
        case VSMenuTopic.UsersGebruikersbeheerExploitant:
          selectedComponent = <UsersComponent siteID={selectedContactID} contacts={contacts} />;
          break;
        case VSMenuTopic.UsersGebruikersbeheerBeheerder:
          selectedComponent = <UsersComponent siteID={selectedContactID} contacts={contacts} />;
          break;
        case VSMenuTopic.Fietsenstallingen:
          if (!hasFietsenstallingenAccess) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <FietsenstallingenComponent type="fietsenstallingen" openControleModal={queryRouter.query.id === 'controle'} />;
          }
          break;
        case VSMenuTopic.Fietskluizen:
          if (!hasFietsenstallingenAccess) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <FietsenstallingenComponent type="fietskluizen" openControleModal={queryRouter.query.id === 'controle'} />;
          }
          break;
        case VSMenuTopic.Buurtstallingen:
          selectedComponent = hasBuurtstallingenAccess ? <BuurtstallingenComponent /> : <AccessDenied />;
          break;
        case VSMenuTopic.BarcodereeksenSleutelhangers: {
          const hasBarcodeAdmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasBarcodeSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasBarcodeAdmin && !hasBarcodeSuperadmin) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <BarcodereeksenComponent type="sleutelhanger" />;
          }
          break;
        }
        case VSMenuTopic.BarcodereeksenFietsstickers: {
          const hasBarcodeAdmin2 = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin);
          const hasBarcodeSuperadmin2 = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          if (!hasBarcodeAdmin2 && !hasBarcodeSuperadmin2) {
            selectedComponent = <AccessDenied />;
          } else {
            selectedComponent = <BarcodereeksenComponent type="sticker" />;
          }
          break;
        }
        case VSMenuTopic.Presentations: {
          const hasDiashow = userHasRight(session?.user?.securityProfile, VSSecurityTopic.diashow_beheer);
          selectedComponent = hasDiashow ? <PresentationsComponent /> : <AccessDenied />;
          break;
        }
        case VSMenuTopic.Settings:
          selectedComponent = <SettingsComponent />;
          break;
        case VSMenuTopic.SettingsGemeente: {
          const handleGemeenteSettingsClose = (confirmClose: boolean) => {
            if (confirmClose && (confirm('Wil je het bewerkformulier verlaten?') === false)) {
              return;
            }
            queryRouter.push('/beheer/home');
          };
          selectedComponent =           
            <GemeenteEdit 
              fietsenstallingtypen={fietsenstallingtypen || []}
              id={selectedContactID} 
              onClose={handleGemeenteSettingsClose} 
            />
          break;
        }
        case VSMenuTopic.SettingsExploitant:
          selectedComponent =           
            <ExploitantEdit 
              id={selectedContactID} 
              onClose={undefined} 
            />
          break;
            // case VSMenuTopic.Abonnementen:
        //   selectedComponent = <AbonnementenComponent type="abonnementen" />;
        //   break;
        case VSMenuTopic.Abonnementsvormen:
          selectedComponent = hasAbonnementsvormenAccess ? <AbonnementsvormenComponent /> : <AccessDenied />;
          break;
        case VSMenuTopic.Accounts:
          selectedComponent = hasAbonnementsvormenAccess ? <AccountsComponent mode="gemeente" /> : <AccessDenied />;
          break;
        case VSMenuTopic.Products:
          selectedComponent =
            userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_admin) && selectedContactID === "1"
              ? <AccountsComponent mode="producten" />
              : <AccessDenied />;
          break;
        case VSMenuTopic.ApisGekoppeldeLocaties:
          selectedComponent = hasFmsPermitsAccess ? (
            <ApisComponent />
          ) : (
            <AccessDenied />
          );
          break;
        // case VSMenuTopic.StallingInfo:
        //   selectedComponent = <StallingInfoComponent />;
        //   break;
        case VSMenuTopic.TestDatabaseApi:
          selectedComponent = <DatabaseApiTest />;
          break;
        case VSMenuTopic.NsKoppeling:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <NsKoppelingComponent />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.Stallingsschermen:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <StallingsschermenComponent />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.PrivacyBeheer:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <PrivacyBeheerComponent />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.DatabaseBulkreserveringen:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <BulkreserveringenTable />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.TestOmgeving:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin)
            && userHasRight(session?.user?.securityProfile, VSSecurityTopic.acceptatie_ontwikkeling) ? (
            <TestOmgeving />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.AzureKosten:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <AzureKostenComponent />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.Achtergrondtaken:
          selectedComponent = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin) ? (
            <AchtergrondtakenComponent />
          ) : (
            <AccessDenied />
          );
          break;
        case VSMenuTopic.Stallingstatus: {
          const hasStallingstatusAccess =
            userHasRight(session?.user?.securityProfile, VSSecurityTopic.rapportages) ||
            userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);
          const stallingsId = typeof queryRouter.query.id === "string" ? queryRouter.query.id : undefined;
          if (!hasStallingstatusAccess) {
            selectedComponent = <AccessDenied />;
          } else if (stallingsId) {
            selectedComponent = <StallingstatusDetailComponent key={stallingsId} stallingsId={stallingsId} />;
          } else {
            selectedComponent = <StallingstatusOverviewComponent />;
          }
          break;
        }
        default:
          console.warn("unknown component", activecomponent);
          selectedComponent = undefined;
          break;
      }

      return selectedComponent;
    } catch (error) {
      console.error("Error rendering component:", error);
      return <div>Error loading component</div>;
    }
  }

  const leftMenuElement = renderLeftMenu({
    selectedContactID,
    activecomponent,
    securityProfile: session?.user?.securityProfile,
    gemeenten: gemeenten || [],
    exploitanten: exploitanten || [],
    onSelect: (componentKey: VSMenuTopic) => handleSelectComponent(componentKey),
    hasAbonnementenModule,
    hasFmsModule,
    hasBuurtstallingenModule,
  });

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-gray-50">
      <TopBar
        gemeenten={gemeenten}
        exploitanten={exploitanten}
        ownOrganisationID={session?.user?.mainContactId || ""}
        selectedOrganisatieID={selectedContactID}
        onOrganisatieSelect={handleSelectGemeente}
      />
      <div className="flex">
        {leftMenuElement}

        {/* Main Content */}
        {/* ${Styles.ContentPage_Body}`} */}
        <div className="flex-1 overflow-auto px-5 py-6 lg:px-10 lg:py-8" style={{ maxHeight: 'calc(100vh - 64px)' }}>
          {renderComponent()}
        </div>
      </div>
    </div>
  );
};

export default BeheerPage;
