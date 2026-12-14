import React, { useEffect, useState } from 'react';

import { useRouter } from 'next/router';
import { useSession } from 'next-auth/react';
import GemeenteEdit from "~/components/contact/GemeenteEdit";
import ContactpersonenEmail from "~/components/beheer/contacts/ContactpersonenEmail";
import Mailsjabloon from "~/components/beheer/contacts/Mailsjabloon";
import DatakwaliteitControles from "~/components/beheer/contacts/DatakwaliteitControles";
import MailfrequentieContactpersonen from "~/components/beheer/contacts/MailfrequentieContactpersonen";
import type { VSFietsenstallingType } from "~/types/parking";
import ParkingEdit from '~/components/parking/ParkingEdit';
import GemeenteFilter from '~/components/beheer/common/GemeenteFilter';
import { getParkingDetails } from "~/utils/parkings";
import type { VSContactGemeenteInLijst } from "~/types/contacts";
import type { ParkingDetailsType } from "~/types/parking";
import { useGemeentenInLijst } from '~/hooks/useGemeenten';
import { useUsers } from '~/hooks/useUsers';
import { useExploitanten } from '~/hooks/useExploitanten';
import { LoadingSpinner } from '../../common/LoadingSpinner';
import { Table } from '~/components/common/Table';
import { IconButton, IconButtonGroup } from '~/components/common/IconButton';
import { Button } from '~/components/common/Button';
import { PageHeader } from '~/components/common/PageHeader';
import { FiArchive, FiArrowLeft, FiEdit2, FiPlus, FiRotateCcw, FiTrash2 } from 'react-icons/fi';
import Link from 'next/link';
import { notifyError, notifySuccess } from '~/utils/client/notifications';
import { userHasRight } from '~/types/utils';
import { VSSecurityTopic } from '~/types/securityprofile';
import { ConfirmPopover } from '~/components/ConfirmPopover';

type GemeenteComponentProps = { 
  fietsenstallingtypen: VSFietsenstallingType[]  
};

const GemeenteComponent: React.FC<GemeenteComponentProps> = (props) => {
  const router = useRouter();
  const { data: session } = useSession();
  const { fietsenstallingtypen } = props;

  const [filteredGemeenten, setFilteredGemeenten] = useState<VSContactGemeenteInLijst[]>([]);
  const [currentContactID, setCurrentContactID] = useState<string | undefined>(undefined);
  const [sortColumn, setSortColumn] = useState<string>("Naam");
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [archiveFilter, setArchiveFilter] = useState<"Actief" | "Verwijderd">("Actief");
  const [deleteAnchorEl, setDeleteAnchorEl] = useState<HTMLElement | null>(null);
  const [contactToDelete, setContactToDelete] = useState<string | null>(null);
  const [archiveAnchorEl, setArchiveAnchorEl] = useState<HTMLElement | null>(null);
  const [contactToArchive, setContactToArchive] = useState<string | null>(null);

  const { users, isLoading: isLoadingUsers, error: errorUsers } = useUsers();
  const { gemeenten, reloadGemeenten, isLoading: isLoadingGemeenten, error: errorGemeenten } = useGemeentenInLijst();
  const { exploitanten, isLoading: isLoadingExploitanten, error: errorExploitanten } = useExploitanten(undefined);

  const hasFietsberaadSuperadmin = userHasRight(session?.user?.securityProfile, VSSecurityTopic.fietsberaad_superadmin);

  useEffect(() => {
    if("id" in router.query) {
      const id = router.query.id;
      if(id) {
        setCurrentContactID(id as string);
      }
    }   
  }, [router.query.id]);

  const handleEditContact = (id: string) => {
    setCurrentContactID(id);
  };

  const handleArchiveClick = (e: React.MouseEvent<HTMLElement>, id: string) => {
    setArchiveAnchorEl(e.currentTarget);
    setContactToArchive(id);
  };

  const handleArchiveCancel = () => {
    setArchiveAnchorEl(null);
    setContactToArchive(null);
  };

  const handleArchiveConfirm = async () => {
    if (!contactToArchive) return;

    try {
      const response = await fetch(`/api/protected/gemeenten/${contactToArchive}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Status: "0" }),
      });
      if (!response.ok) {
        throw new Error('Failed to archive gemeente');
      }

      reloadGemeenten();
      notifySuccess('De data-eigenaar is gearchiveerd.');
    } catch (error) {
      console.error('Error archiving gemeente:', error);
      notifyError('Er is een fout opgetreden bij het archiveren van de data-eigenaar.');
    } finally {
      setArchiveAnchorEl(null);
      setContactToArchive(null);
    }
  };

  const handleUnarchiveContact = async (id: string) => {
    try {
      const response = await fetch(`/api/protected/gemeenten/${id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ Status: "1" }),
      });
      if (!response.ok) {
        throw new Error('Failed to unarchive gemeente');
      }

      reloadGemeenten();
      notifySuccess('De data-eigenaar is hersteld.');
    } catch (error) {
      console.error('Error unarchiving gemeente:', error);
      notifyError('Er is een fout opgetreden bij het herstellen van de data-eigenaar.');
    }
  };

  const handleDeleteClick = (e: React.MouseEvent<HTMLElement>, id: string) => {
    setDeleteAnchorEl(e.currentTarget);
    setContactToDelete(id);
  };

  const handleDeleteCancel = () => {
    setDeleteAnchorEl(null);
    setContactToDelete(null);
  };

  const handleDeleteConfirm = async () => {
    if (!contactToDelete) return;

    try {
      const response = await fetch(`/api/protected/gemeenten/${contactToDelete}`, {
        method: 'DELETE',
      });
      if (!response.ok) {
        throw new Error('Failed to delete gemeente');
      }

      reloadGemeenten();
      setCurrentContactID(undefined);
      notifySuccess('De data-eigenaar is verwijderd.');
    } catch (error) {
      console.error('Error deleting gemeente:', error);
      notifyError('Er is een fout opgetreden bij het verwijderen van de data-eigenaar.');
    } finally {
      setDeleteAnchorEl(null);
      setContactToDelete(null);
    }
  };

  // const getBeheert = (contact: VSContactGemeenteInLijst) => {
  //   const managedIDs = contact.isManagingContacts?.map(c => c.childSiteID) || [];
  //   const selected = managedIDs.map(id => {
  //     // Check if it's a gemeente
  //     const gemeente = gemeenten.find(g => g.ID === id);
  //     if (gemeente) return gemeente.CompanyName;
  //     // Check if it's an exploitant
  //     const exploitant = exploitanten.find(e => e.ID === id);
  //     if (exploitant) return exploitant.CompanyName;
  //     return "Onbekende organisatie";
  //   });
  //   return selected.sort().map(o => <>{o}<br/></>);
  // };

  const getWordtBeheerdDoor = (contact: VSContactGemeenteInLijst) => {
    const exploitantIDs = contact.isManagedByContacts?.map(c => c.parentSiteID) || [];
    const selected = exploitantIDs.map(id => {
      const exploitant = exploitanten.find(e => e.ID === id);
      return exploitant?.CompanyName || "Onbekende exploitant";
    }).sort();
    if (selected.length === 0) return null;

    const maxShown = 3;
    const shown = selected.slice(0, maxShown);
    const hidden = selected.slice(maxShown);
    return (
      <span>
        {shown.join(', ')}
        {hidden.length > 0 && (
          <span className="ml-1 whitespace-nowrap text-gray-500" title={hidden.join('\n')}>
            +{hidden.length} meer
          </span>
        )}
      </span>
    );
  };

  const getContactpersoonNaam = (contact: VSContactGemeenteInLijst) => {
    const contactpersoon = contact.contactpersoon;
    if (!contactpersoon) return '';
    return contactpersoon.DisplayName?.trim() || contactpersoon.UserName;
  };

  const handleSort = (header: string) => {
    if (sortColumn === header) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc');
    } else {
      setSortColumn(header);
      setSortDirection('asc');
    }
  };

  const getSortedData = () => {
    // Apply archive filter
    // Use filteredGemeenten which includes text filter from GemeenteFilter
    const sourceData = filteredGemeenten;
    const archiveFiltered = sourceData.filter(contact => {
      const matchesArchiveFilter = archiveFilter === "Actief" 
        ? contact.Status === "1" 
        : contact.Status === "0";
      return matchesArchiveFilter;
    });

    const sorted = [...archiveFiltered].sort((a, b) => {
      let aValue: string = '';
      let bValue: string = '';

      switch (sortColumn) {
        case 'Naam':
          aValue = a.CompanyName || '';
          bValue = b.CompanyName || '';
          break;
        case 'Contactpersoon':
          aValue = getContactpersoonNaam(a);
          bValue = getContactpersoonNaam(b);
          break;
        default:
          aValue = a.CompanyName || '';
          bValue = b.CompanyName || '';
      }

      return sortDirection === 'asc' 
        ? aValue.localeCompare(bValue)
        : bValue.localeCompare(aValue);
    });

    return sorted;
  };

  const renderOverview = () => {
    const sortedData = getSortedData();
    return (
      <div>
        <PageHeader
          title={archiveFilter === "Actief" ? "Data-eigenaren" : "Gearchiveerde data-eigenaren"}
          actions={
            <>
              {hasFietsberaadSuperadmin && (
                archiveFilter === "Actief" ? (
                  <Button variant="secondary" icon={FiArchive} onClick={() => setArchiveFilter("Verwijderd")}>
                    Gearchiveerde data-eigenaren
                  </Button>
                ) : (
                  <Button variant="secondary" icon={FiArrowLeft} onClick={() => setArchiveFilter("Actief")}>
                    Terug naar data-eigenaren
                  </Button>
                )
              )}
              {archiveFilter === "Actief" && (
                <Button icon={FiPlus} onClick={() => handleEditContact('new')}>
                  Nieuwe data-eigenaar
                </Button>
              )}
            </>
          }
        />

        {archiveFilter === "Actief" ? (
          <GemeenteFilter
            gemeenten={gemeenten}
            users={users}
            exploitanten={exploitanten}
            onFilterChange={setFilteredGemeenten}
            showStallingenFilter={true}
            showUsersFilter={true}
            showExploitantenFilter={true}
            showModulesFilter={true}
            showWebsiteFilter={true}
          />
        ) : (
          <GemeenteFilter
            gemeenten={gemeenten}
            users={users}
            exploitanten={exploitanten}
            onFilterChange={setFilteredGemeenten}
            showStallingenFilter={false}
            showUsersFilter={false}
            showExploitantenFilter={false}
            showModulesFilter={false}
          />
        )}

        <p className="text-sm text-gray-500">
          {sortedData.length} {sortedData.length === 1 ? 'data-eigenaar' : 'data-eigenaren'}
        </p>

        <Table 
          columns={[
            {
              header: 'Naam',
              accessor: 'CompanyName'
            },
            {
              header: 'Contactpersoon',
              accessor: (contact: VSContactGemeenteInLijst) => {
                const naam = getContactpersoonNaam(contact);
                if (!naam || !contact.contactpersoon) return null;
                return (
                  <Link
                    href={`/beheer/usersgebruikersbeheerfietsberaad/${contact.contactpersoon.UserID}`}
                    className="text-blue-600 hover:underline"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {naam}
                  </Link>
                );
              }
            },
            // TODO: Re-enable when needed
            // ...(hasFietsberaadSuperadmin ? [{
            //   header: "Beheert", 
            //   accessor: (contact: VSContactGemeenteInLijst) => getBeheert(contact)
            // }] : []),
            ...(hasFietsberaadSuperadmin ? [{
              header: "Organisaties met toegang", 
              accessor: (contact: VSContactGemeenteInLijst) => getWordtBeheerdDoor(contact)
            }] : []),
            {
              header: 'Acties',
              className: 'w-px',
              accessor: (contact) => {
                const isArchived = contact.Status === "0";
                const showArchive = !isArchived && hasFietsberaadSuperadmin;
                const showUnarchive = isArchived && hasFietsberaadSuperadmin && archiveFilter === "Verwijderd";
                const showDelete = isArchived && hasFietsberaadSuperadmin && archiveFilter === "Verwijderd";
                const showEdit = archiveFilter === "Actief";

                return (
                  <IconButtonGroup>
                    {showEdit && (
                      <IconButton icon={FiEdit2} label="Bewerken" onClick={() => handleEditContact(contact.ID)} />
                    )}
                    {showArchive && (
                      <IconButton icon={FiArchive} label="Archiveren" onClick={(e) => handleArchiveClick(e, contact.ID)} />
                    )}
                    {showUnarchive && (
                      <IconButton icon={FiRotateCcw} label="Herstellen" onClick={() => handleUnarchiveContact(contact.ID)} />
                    )}
                    {showDelete && (
                      <IconButton icon={FiTrash2} label="Verwijderen" variant="danger" onClick={(e) => handleDeleteClick(e, contact.ID)} />
                    )}
                  </IconButtonGroup>
                );
              }
            }
          ]}
          data={sortedData}
          className="mt-2"
          onRowClick={archiveFilter === "Actief" ? (contact) => handleEditContact(contact.ID) : undefined}
          emptyMessage={archiveFilter === "Actief" ? "Geen data-eigenaren gevonden" : "Geen gearchiveerde data-eigenaren"}
          sortableColumns={["Naam", "Contactpersoon"]}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={handleSort}
        />

        <ConfirmPopover
          open={Boolean(deleteAnchorEl)}
          anchorEl={deleteAnchorEl}
          onClose={handleDeleteCancel}
          onConfirm={handleDeleteConfirm}
          title="Organisatie verwijderen"
          message="Weet je zeker dat je deze organisatie wilt verwijderen? Dit kan niet ongedaan worden gemaakt."
          confirmText="Verwijderen"
          cancelText="Annuleren"
        />

        <ConfirmPopover
          open={Boolean(archiveAnchorEl)}
          anchorEl={archiveAnchorEl}
          onClose={handleArchiveCancel}
          onConfirm={handleArchiveConfirm}
          title="Data-eigenaar archiveren"
          message="Weet je zeker dat je deze data-eigenaar wilt archiveren? Je kunt deze later herstellen via 'Gearchiveerde data-eigenaren'."
          confirmText="Archiveren"
          cancelText="Annuleren"
        />
      </div>
    );
  };

  const renderEdit = (isSm = false) => {
    const showGemeenteEdit = currentContactID !== undefined;

    if(!showGemeenteEdit) {
      return null;
    }

    const handleOnClose = async (confirmClose = false) => {
      if (confirmClose && (confirm('Wil je het bewerkformulier verlaten?')===false)) { 
        return;
      }
        
      if(showGemeenteEdit) {
        reloadGemeenten();
        setCurrentContactID(undefined);
      } 
    }

    return (
      <GemeenteEdit 
        id={currentContactID} 
        fietsenstallingtypen={fietsenstallingtypen} 
        onClose={handleOnClose} 
      />
    );
  };

  if(isLoadingUsers || isLoadingGemeenten || isLoadingExploitanten) {
    const whatIsLoading = [
        isLoadingUsers && "Gebruikers",
        isLoadingGemeenten && "Gemeenten",
        isLoadingExploitanten && "Exploitanten",
    ].filter(Boolean).join(" + ");
    return <LoadingSpinner message={whatIsLoading + ' laden'} />;
  }

  if(errorUsers || errorGemeenten || errorExploitanten) {
    return <div>Error: {errorUsers || errorGemeenten || errorExploitanten}</div>;
  }

  const id = router.query.id as string | undefined;
  if (id === "mail-contactpersonen") {
    return <ContactpersonenEmail />;
  }
  if (id === "mailfrequentie-contactpersonen") {
    return <MailfrequentieContactpersonen />;
  }
  if (id === "mailsjabloon") {
    return <Mailsjabloon />;
  }
  if (id === "datakwaliteitcontroles") {
    return <DatakwaliteitControles />;
  }

  return (
    <div>
      {currentContactID === undefined ? renderOverview() : renderEdit()}
    </div>
  );
};

export default GemeenteComponent;
