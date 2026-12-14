import React, { useState, useEffect } from 'react';
import { useRouter } from 'next/router';
import { VSUserRoleValuesNew } from '~/types/users';
import { UserEditComponent } from './UserEditComponent';
import ExploitantManagementComponent from './ExploitantManagementComponent';
import { displayInOverlay } from '~/components/Overlay';
import { ConfirmPopover } from '~/components/ConfirmPopover';
import { LoadingSpinner } from '~/components/beheer/common/LoadingSpinner';
import { useUsers } from '~/hooks/useUsers';
import { getNewRoleLabel, userHasRight } from '~/types/utils';
import { Table, type Column } from '~/components/common/Table';
import { IconButton, IconButtonGroup } from '~/components/common/IconButton';
import { FiEdit2, FiLogIn, FiPlus, FiTrash2, FiUsers } from 'react-icons/fi';
import { SearchFilter } from '~/components/common/SearchFilter';
import { Button } from '~/components/common/Button';
import { PageHeader } from '~/components/common/PageHeader';
import { Badge } from '~/components/common/Badge';
import { FilterBar, FilterField, filterControlClassName } from '~/components/common/FilterBar';
import { notifyError, notifySuccess } from '~/utils/client/notifications';
import { signIn, useSession } from 'next-auth/react';
import { VSSecurityTopic } from '~/types/securityprofile';

type UserComponentProps = { 
  siteID: string | null,
  contacts: {ID: string, CompanyName: string, ItemType?: string}[],
  /** When set, opens the "Bewerk gebruiker" modal for this user (e.g. from URL /beheer/.../userId) */
  initialEditUserId?: string,
};

const UsersComponent: React.FC<UserComponentProps> = (props) => {
  const router = useRouter();
  const roles = Object.values(VSUserRoleValuesNew).map(role => ({
    label: getNewRoleLabel(role),
    value: role.toString()
  }))
  const [id, setId] = useState<string | undefined>(props.initialEditUserId);
  const [deleteAnchorEl, setDeleteAnchorEl] = useState<HTMLElement | null>(null);
  const [userToDelete, setUserToDelete] = useState<string | null>(null);
  const [archiveAnchorEl, setArchiveAnchorEl] = useState<HTMLElement | null>(null);
  const [userToArchive, setUserToArchive] = useState<string | null>(null);
  const [userFilter, setUserFilter] = useState<string | undefined>(undefined);
  const [roleFilter, setRoleFilter] = useState<string | undefined>(undefined);
  const [organizationFilter, setOrganizationFilter] = useState<string | undefined>(undefined);
  const [archivedUserIds, setArchivedUserIds] = useState<string[]>([]);
  const [archivedFilter, setArchivedFilter] = useState<"Yes" | "No" | "Only">("No");
  const [sortColumn, setSortColumn] = useState<string | undefined>(undefined);
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc');
  const [hasFullAdminRight, setHasFullAdminRight] = useState<boolean>(false);
  const [hasLimitedAdminRight, setHasLimitedAdminRight] = useState<boolean>(false);
  const [hasManageExploitantsRights, setHasManageExploitantsRights] = useState<boolean>(false);
  const [addRemoveExploitant, setAddRemoveExploitant] = useState<boolean>(false);

  const { users, isLoading: isLoadingUsers, error: errorUsers, reloadUsers } = useUsers(props.siteID ?? undefined);
  const { data: session } = useSession();

  // Get organizations that have at least one user
  const organizationsWithUsers = React.useMemo(() => {
    const organizationIds = new Set(users.map(user => user.ownOrganizationID));
    return props.contacts.filter(contact => organizationIds.has(contact.ID));
  }, [users, props.contacts]);

  useEffect(() => {
    setHasManageExploitantsRights(
      userHasRight(session?.user?.securityProfile, VSSecurityTopic.exploitanten_beheerrecht)
    );
  }, [session?.user]);

  // Clear organization filter if selected organization no longer has users
  React.useEffect(() => {
    if (organizationFilter && !organizationsWithUsers.some(org => org.ID === organizationFilter)) {
      setOrganizationFilter(undefined);
    }
  }, [organizationFilter, organizationsWithUsers]);

  // Fetch archived users on component mount
  useEffect(() => {
    const fetchArchivedUsers = async () => {
      try {
        const response = await fetch('/api/protected/archive/user/list');
        if (response.ok) {
          const data = await response.json();
          setArchivedUserIds(data.archivedUserIds);
        }
      } catch (error) {
        console.error('Error fetching archived users:', error);
      }
    };
    fetchArchivedUsers();
  }, []);

  // Check if user has correct access rights
  useEffect(() => {
    setHasFullAdminRight(
      userHasRight(session?.user?.securityProfile, VSSecurityTopic.gebruikers_dataeigenaar_admin)
    );
    setHasLimitedAdminRight(
      userHasRight(session?.user?.securityProfile, VSSecurityTopic.gebruikers_dataeigenaar_beperkt)
    );
  }, [session?.user]);

  const handleResetPassword = (userId: string) => {
    // Placeholder for reset password logic
    console.log(`Reset password for user: ${userId}`);
  };

  const getUsersBasePath = () => {
    // Extract base path e.g. /beheer/usersgebruikersbeheerfietsberaad from current URL
    const pathname = typeof window !== 'undefined' ? window.location.pathname : router.asPath;
    const segments = pathname.split('/').filter(Boolean);
    return '/' + segments.slice(0, 2).join('/') || '/beheer';
  };

  const handleEditUser = (userId: string) => {
    setId(userId);
    // Use History API to update URL without triggering Next.js navigation (avoids route switch and flicker)
    const basePath = getUsersBasePath();
    const newUrl = `${basePath}/${userId}`;
    window.history.pushState(null, '', newUrl);
  };

  const handleDeleteClick = (event: React.MouseEvent<HTMLElement>, userId: string) => {
    setDeleteAnchorEl(event.currentTarget);
    setUserToDelete(userId);
  };

  const handleDeleteConfirm = async () => {
    if (!userToDelete) return;

    try {
      const response = await fetch(`/api/protected/security_users/${userToDelete}`, {
        method: 'DELETE',
      });

      if (!response.ok) {
        throw new Error('Failed to delete user');
      }

      // Refresh the user list
      reloadUsers();
      notifySuccess('De gebruiker is verwijderd.');
    } catch (error) {
      console.error('Error deleting user:', error);
      notifyError('Er is een fout opgetreden bij het verwijderen van de gebruiker.');
    }
  };

  const handleDeleteCancel = () => {
    setDeleteAnchorEl(null);
    setUserToDelete(null);
  };

  const handleArchiveClick = (event: React.ChangeEvent<HTMLElement>, userId: string) => {
    setArchiveAnchorEl(event.currentTarget);
    setUserToArchive(userId);
  };

  const handleArchiveCancel = () => {
    setArchiveAnchorEl(null);
    setUserToArchive(null);
  };

  const handleArchiveConfirm = () => {
    if (!userToArchive) return;
    void handleArchiveToggle(userToArchive, archivedUserIds.includes(userToArchive));
  };

  const handleArchiveToggle = async (userId: string, isCurrentlyArchived: boolean) => {
    try {
      const response = await fetch('/api/protected/archive/user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          userId: userId,
          archived: !isCurrentlyArchived
        })
      });

      if (response.ok) {
        // Update the archivedUserIds state
        if (isCurrentlyArchived) {
          setArchivedUserIds(prev => prev.filter(id => id !== userId));
        } else {
          setArchivedUserIds(prev => [...prev, userId]);
        }
        notifySuccess(isCurrentlyArchived ? 'De gebruiker is uit het archief gehaald.' : 'De gebruiker is gearchiveerd.');
      } else {
        console.error('Failed to update archive status');
        notifyError('De archiefstatus van de gebruiker kon niet worden aangepast.');
      }
    } catch (error) {
      console.error('Error updating archive status:', error);
      notifyError('De archiefstatus van de gebruiker kon niet worden aangepast.');
    }
  };

  const handleLoginAsUser = async (userId: string, userName: string) => {
    if (!userId || !userName) return;

    try {
      // First get the auth token
      const tokenResponse = await fetch(`/api/security/gettoken/${encodeURIComponent(userId)}`);
      
      if (!tokenResponse.ok) {
        console.error("Failed to get token:");
        return;
      }

      const { token } = await tokenResponse.json() as { token: string };

      // Attempt to sign in using the token provider
      await signIn("token-login", {
        userid: userId,
        token,
        redirect: true,
        callbackUrl: "/beheer"
      });
    } catch (error) {
      console.error("Error during login:", error);
    }
  };

  const handleSort = (header: string) => {
    if (sortColumn !== header) {
      setSortColumn(header);
      setSortDirection('asc');
    } else if (sortDirection === 'asc') {
      setSortDirection('desc');
    } else {
      setSortColumn(undefined);
      setSortDirection('asc');
    }
  };

  const handleResetFilters = () => {
    setUserFilter(undefined);
    setRoleFilter(undefined);
    setOrganizationFilter(undefined);
    setArchivedFilter("No");
  };


  const filteredusers = users
    .filter((user) => 
      (!userFilter || userFilter === "") || 
      user.DisplayName?.toLowerCase().includes((userFilter || "").toLowerCase()) ||
      user.UserName?.toLowerCase().includes((userFilter || "").toLowerCase())
    )
    .filter((user) => {
      if (!roleFilter) return true;
      return user.securityProfile?.roleId === roleFilter;
    })
    .filter((user) => {
      if (!organizationFilter) return true;
      return user.ownOrganizationID === organizationFilter;
    })
    .filter((user) => {
      const isArchived = archivedUserIds.includes(user.UserID);
      if (archivedFilter === "Yes") {
        return true;
      } else if (archivedFilter === "Only") {
        return isArchived;
      } else {
        return !isArchived;
      }
    });

  const sortedUsers = React.useMemo(() => {
    if (!sortColumn) {
      // Default sorting: type, org, name
      return [...filteredusers].sort((a, b) => {
        const aType = a.isOwnOrganization ? 'Intern' : 'Extern';
        const bType = b.isOwnOrganization ? 'Intern' : 'Extern';
        if (aType !== bType) {
          return aType === 'Intern' ? -1 : 1;
        }
        const aOrg = props.contacts.find(contact => contact.ID === a.ownOrganizationID)?.CompanyName || "";
        const bOrg = props.contacts.find(contact => contact.ID === b.ownOrganizationID)?.CompanyName || "";
        if (aOrg !== bOrg) {
          return aOrg.localeCompare(bOrg);
        }
        return (a.DisplayName || "").localeCompare(b.DisplayName || "");
      });
    }
    const direction = sortDirection === 'desc' ? -1 : 1;
    if (sortColumn === 'Naam') {
      return [...filteredusers].sort((a, b) => direction * (a.DisplayName || "").localeCompare(b.DisplayName || ""));
    }
    if (sortColumn === 'Organisatie') {
      return [...filteredusers].sort((a, b) => {
        const aOrg = props.contacts.find(contact => contact.ID === a.ownOrganizationID)?.CompanyName || "";
        const bOrg = props.contacts.find(contact => contact.ID === b.ownOrganizationID)?.CompanyName || "";
        return direction * aOrg.localeCompare(bOrg);
      });
    }
    if (sortColumn === 'Rol') {
      return [...filteredusers].sort((a, b) => {
        const aRole = roles.find((r) => r.value === a.securityProfile?.roleId)?.label || '';
        const bRole = roles.find((r) => r.value === b.securityProfile?.roleId)?.label || '';
        return direction * aRole.localeCompare(bRole);
      });
    }
    return filteredusers;
  }, [filteredusers, sortColumn, sortDirection, props.contacts, roles]);

  const title = "Gebruikers";

  const clearModalAndUrl = () => {
    const wasEditingUserId = id;
    setId(undefined);
    // Use History API to clear userId from URL without triggering Next.js navigation (avoids flicker)
    const pathname = typeof window !== 'undefined' ? window.location.pathname : router.asPath;
    if (wasEditingUserId && pathname.endsWith(`/${wasEditingUserId}`)) {
      const basePath = getUsersBasePath();
      window.history.replaceState(null, '', basePath);
    }
  };

  const handleUserEditClose = (userChanged: boolean, confirmClose: boolean) => {
    if (confirmClose && (confirm('Wil je het bewerkformulier verlaten?')===false)) { 
      return;
    }

    clearModalAndUrl();

    if (userChanged) { reloadUsers(); }
  }

  const renderOverview = () => {
    if (isLoadingUsers) {
      return <LoadingSpinner message="Gebruikers laden" />;
    }

    if (errorUsers) {
      return <div>Error: {errorUsers}</div>;
    }

    // Show exploitant management component when in management mode
    if (addRemoveExploitant) {
      return (
        <ExploitantManagementComponent
          onCancel={() => setAddRemoveExploitant(false)}
          onSave={() => {
            setAddRemoveExploitant(false)
            reloadUsers();
          }}
        />
      );
    }

    const columns: Column<any>[] = [
      // {
      //   header: 'ID',
      //   accessor: 'UserID',
      // },
      {
        header: 'Naam',
        accessor: 'DisplayName',
      },
      {
        header: 'Organisatie',
        accessor: (user: any) => {
          const organizationName = props.contacts.find(contact => contact.ID === user.ownOrganizationID)?.CompanyName || "Onbekende organisatie";
          return organizationName;
        },
      },
      {
        header: 'Rol',
        accessor: (user) => {
          const role = roles.find((r) => r.value === user.securityProfile?.roleId);
          return role?.label || '--';
        },
      },
      {
        header: 'Type',
        accessor: (user) => (
          user.isOwnOrganization ? <Badge color="blue">Intern</Badge> : <Badge color="gray">Extern</Badge>
        ),
      },
      {
        header: 'Status',
        accessor: (user) => (
          user.Status === "1" ? <Badge color="green">Actief</Badge> : <Badge color="red">Inactief</Badge>
        ),
      },
      ...(session?.user?.mainContactId === "1" ? [{
        header: 'Gearchiveerd',
        accessor: (user: any) => {
          const isArchived = archivedUserIds.includes(user.UserID);
          return (
            <input
              type="checkbox"
              checked={isArchived}
              aria-label={isArchived ? 'Uit archief halen' : 'Archiveren'}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => handleArchiveClick(e, user.UserID)}
              className="cursor-pointer w-4 h-4 text-blue-600 bg-gray-100 border-gray-300 rounded focus:ring-blue-500"
            />
          );
        },
      }] : []),
      {
        header: 'Acties',
        className: 'w-px',
        accessor: (user) => (
          <IconButtonGroup>
            {/* <button onClick={() => handleResetPassword(user.UserID)} className="text-blue-500 mx-1 disabled:opacity-40" disabled={true || !user.isOwnOrganization}>🔑</button> */}
            <IconButton icon={FiEdit2} label="Bewerken" onClick={() => handleEditUser(user.UserID)} />
            {process.env.NODE_ENV === "development" &&
              session?.user?.mainContactId === "1" && (
                <IconButton
                  icon={FiLogIn}
                  label="Inloggen als deze gebruiker"
                  onClick={() => {
                    if(confirm('Wil je inloggen als deze gebruiker?')) {
                      handleLoginAsUser(user.UserID, user.UserName || '')
                    }
                  }}
                />
              )}
            {hasFullAdminRight && (
              <IconButton
                icon={FiTrash2}
                label={user.isOwnOrganization ? "Verwijderen" : "Externe gebruikers kunnen hier niet verwijderd worden"}
                variant="danger"
                disabled={!user.isOwnOrganization}
                onClick={(e) => handleDeleteClick(e, user.UserID)}
              />
            )}
          </IconButtonGroup>
        ),
      },
    ];

    // const theuser = id && users.find((user) => user.UserID === id);
    const currentGemeente = props.contacts.find(contact => contact.ID === props.siteID);
    return (
      <>
      { id && (
        displayInOverlay(
          <UserEditComponent 
            id={id}      
            siteID={props.siteID}
            siteCompanyName={currentGemeente?.CompanyName || "onbekend"}
            onClose={handleUserEditClose} 
          />, false, "Gebruiker bewerken", clearModalAndUrl)
      )}
      <div className={`${id!==undefined ? "hidden" : ""}`}>
        <PageHeader
          title={title}
          description={props.siteID !== "1" && (
            <>
              Op deze pagina kunt u de toegangsrechten van interne en externe gebruikers {hasManageExploitantsRights ? "instellen" : "bekijken"}.
              {' '}Met &quot;Externe organisaties beheren&quot; kunt u {hasManageExploitantsRights ? "selecteren" : "bekijken"} welke externe organisaties toegang tot uw organisatie hebben.
            </>
          )}
          actions={
            <>
              {props.siteID !== "1" && hasManageExploitantsRights && (
                <Button variant="secondary" icon={FiUsers} onClick={() => setAddRemoveExploitant(true)}>
                  Externe organisaties beheren
                </Button>
              )}
              {hasFullAdminRight && (
                <Button icon={FiPlus} onClick={() => setId('new')}>
                  Nieuwe gebruiker
                </Button>
              )}
            </>
          }
        />

        <FilterBar
          onReset={handleResetFilters}
          canReset={!!userFilter || !!roleFilter || !!organizationFilter || archivedFilter !== "No"}
        >
          <SearchFilter
            id="filterUser"
            label="Zoeken"
            placeholder="Naam of gebruikersnaam"
            value={userFilter || ""}
            onChange={(value) => setUserFilter(value)}
            className="w-72"
            inputClassName={filterControlClassName}
          />
          <FilterField label="Organisatie" htmlFor="organizationFilter">
            <select 
              id="organizationFilter" 
              className={filterControlClassName}
              value={organizationFilter || ""}
              onChange={(e) => setOrganizationFilter(e.target.value || undefined)}
            >
              <option value="">Alle organisaties</option>
              {organizationsWithUsers.map((contact) => (
                <option key={contact.ID} value={contact.ID}>
                  {contact.CompanyName}
                </option>
              ))}
            </select>
          </FilterField>
          <FilterField label="Rol" htmlFor="roleFilter">
            <select 
              id="roleFilter" 
              className={filterControlClassName}
              value={roleFilter || ""}
              onChange={(e) => setRoleFilter(e.target.value || undefined)}
            >
              <option value="">Alle rollen</option>
              {roles.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>
          </FilterField>
          {session?.user?.mainContactId === "1" && (
            <FilterField label="Gearchiveerde gebruikers" htmlFor="archivedFilter">
              <select 
                id="archivedFilter" 
                className={filterControlClassName}
                value={archivedFilter}
                onChange={(e) => setArchivedFilter(e.target.value as "Yes" | "No" | "Only")}
              >
                <option value="No">Verbergen</option>
                <option value="Yes">Tonen</option>
                <option value="Only">Alleen deze tonen</option>
              </select>
            </FilterField>
          )}
        </FilterBar>

        <p className="text-sm text-gray-500">
          {sortedUsers.length} {sortedUsers.length === 1 ? 'gebruiker' : 'gebruikers'}
          {sortedUsers.length !== users.length && ` (van ${users.length})`}
        </p>

        <Table 
          columns={columns}
          data={sortedUsers}
          className="mt-2"
          sortableColumns={organizationFilter ? ['Naam', 'Rol'] : ['Naam', 'Organisatie', 'Rol']}
          sortColumn={sortColumn}
          sortDirection={sortDirection}
          onSort={handleSort}
          onRowClick={(user) => handleEditUser(user.UserID)}
          emptyMessage="Geen gebruikers gevonden met deze filters"
        />

      </div>

      <ConfirmPopover
        open={Boolean(deleteAnchorEl)}
        anchorEl={deleteAnchorEl}
        onClose={handleDeleteCancel}
        onConfirm={handleDeleteConfirm}
        title="Gebruiker verwijderen"
        message="Weet je zeker dat je deze gebruiker wilt verwijderen? Deze actie kan niet ongedaan worden gemaakt."
        confirmText="Verwijderen"
        cancelText="Annuleren"
      />

      <ConfirmPopover
        open={Boolean(archiveAnchorEl)}
        anchorEl={archiveAnchorEl}
        onClose={handleArchiveCancel}
        onConfirm={handleArchiveConfirm}
        title={userToArchive && archivedUserIds.includes(userToArchive) ? "Gebruiker uit archief halen" : "Gebruiker archiveren"}
        message={userToArchive && archivedUserIds.includes(userToArchive)
          ? "Weet je zeker dat je deze gebruiker uit het archief wilt halen?"
          : "Weet je zeker dat je deze gebruiker wilt archiveren?"}
        confirmText={userToArchive && archivedUserIds.includes(userToArchive) ? "Uit archief halen" : "Archiveren"}
        cancelText="Annuleren"
      />
      </>
    );
  };

  return renderOverview();
};

export default UsersComponent;
